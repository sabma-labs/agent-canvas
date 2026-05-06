// Prevents additional console window on Windows in release
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod google;
mod bookkeeping;
mod llm;
mod ocr;
mod telegram;
mod whatsapp;

use reqwest::Client;
use std::sync::{Arc, Mutex};
use std::fs;
use std::path::PathBuf;
use std::process;
use std::process::Command;
use std::time::Duration;
use std::time::{SystemTime, UNIX_EPOCH};
use tokio::time::sleep;

const DEFAULT_WHATSAPP_PORT: u16 = 51234;

fn whatsapp_port() -> u16 {
    std::env::var("WHATSAPP_SIDECAR_PORT")
        .ok()
        .and_then(|v| v.parse::<u16>().ok())
        .unwrap_or(DEFAULT_WHATSAPP_PORT)
}

fn terminate_sidecar_pid(pid: u32) {
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .spawn();
    }

    #[cfg(not(windows))]
    {
        let _ = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .spawn();
    }
}

async fn sidecar_healthy(port: u16) -> bool {
    let url = format!("http://127.0.0.1:{}/status", port);
    match Client::new()
        .get(url)
        .timeout(Duration::from_millis(800))
        .send()
        .await
    {
        Ok(res) => res.status().is_success(),
        Err(_) => false,
    }
}

async fn wait_for_sidecar_healthy(port: u16, attempts: usize, delay_ms: u64) -> bool {
    for _ in 0..attempts {
        if sidecar_healthy(port).await {
            return true;
        }
        sleep(Duration::from_millis(delay_ms)).await;
    }
    false
}

fn spawn_sidecar_exe(exe_path: &PathBuf, port: u16) -> Result<u32, String> {
    let mut cmd = Command::new(exe_path);
    cmd.env("PORT", port.to_string());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // CREATE_NO_WINDOW so release app doesn't flash a console.
        cmd.creation_flags(0x0800_0000);
    }

    cmd.spawn()
        .map(|child| child.id())
        .map_err(|e| format!("failed to spawn {}: {}", exe_path.display(), e))
}

fn spawn_sidecar_with_node(node_path: &PathBuf, script_path: &PathBuf, port: u16) -> Result<u32, String> {
    let mut cmd = Command::new(node_path);
    cmd.arg(script_path).env("PORT", port.to_string());

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }

    cmd.spawn().map(|child| child.id()).map_err(|e| {
        format!(
            "failed to spawn node sidecar {} {}: {}",
            node_path.display(),
            script_path.display(),
            e
        )
    })
}

#[cfg(unix)]
fn ensure_executable(path: &PathBuf) -> Result<(), String> {
    use std::os::unix::fs::PermissionsExt;

    let metadata = fs::metadata(path)
        .map_err(|e| format!("failed to read metadata {}: {}", path.display(), e))?;
    let mut perms = metadata.permissions();
    let mode = perms.mode();
    perms.set_mode(mode | 0o111);
    fs::set_permissions(path, perms)
        .map_err(|e| format!("failed to set executable permission {}: {}", path.display(), e))
}

#[cfg(not(unix))]
fn ensure_executable(_path: &PathBuf) -> Result<(), String> {
    Ok(())
}

fn stage_runtime_sidecar_files(node_src: &PathBuf, script_src: &PathBuf) -> Result<(PathBuf, PathBuf), String> {
    let base = std::env::temp_dir().join("AgentCanvas").join("whatsapp-runtime");
    fs::create_dir_all(&base)
        .map_err(|e| format!("failed to create runtime dir {}: {}", base.display(), e))?;

    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0);
    let pid = process::id();

    let node_dst = base.join(format!(
        "whatsapp-node-{}-{}{}",
        pid,
        stamp,
        std::env::consts::EXE_SUFFIX
    ));
    let script_dst = base.join(format!("whatsapp-sidecar-{}-{}.cjs", pid, stamp));

    fs::copy(node_src, &node_dst).map_err(|e| {
        format!(
            "failed to copy node runtime {} -> {}: {}",
            node_src.display(),
            node_dst.display(),
            e
        )
    })?;
    fs::copy(script_src, &script_dst).map_err(|e| {
        format!(
            "failed to copy sidecar script {} -> {}: {}",
            script_src.display(),
            script_dst.display(),
            e
        )
    })?;

    ensure_executable(&node_dst)?;

    Ok((node_dst, script_dst))
}

/// Return all directories where bundled resources might live, in priority order.
/// Covers:
///   - Windows installer layout: exe_dir/  and  exe_dir/resources/
///   - macOS .app bundle:        exe_dir/../Resources/  (Contents/Resources)
///   - Generic unix layout:      exe_dir/resources/  and  exe_dir/Resources/
fn resource_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            // Exe-adjacent (Windows installer places files here)
            dirs.push(dir.to_path_buf());
            // macOS .app: Contents/MacOS/../Resources = Contents/Resources
            if let Some(parent) = dir.parent() {
                dirs.push(parent.join("Resources"));
            }
            // Generic lower-case resources subdir (Linux / dev layouts)
            dirs.push(dir.join("resources"));
            // Upper-case variant
            dirs.push(dir.join("Resources"));
        }
    }
    dirs
}

fn candidate_sidecar_paths() -> Vec<PathBuf> {
    let mut paths = Vec::new();
    for base in resource_dirs() {
        paths.push(base.join("whatsapp-sidecar"));
        paths.push(base.join("whatsapp-sidecar.exe"));
        paths.push(base.join("sidecars").join("whatsapp").join("dist").join("whatsapp-sidecar"));
        paths.push(base.join("sidecars").join("whatsapp").join("dist").join("whatsapp-sidecar.exe"));
    }
    paths
}

fn candidate_node_sidecar_pairs() -> Vec<(PathBuf, PathBuf)> {
    let mut pairs = Vec::new();
    let script_name = "whatsapp-sidecar.cjs";
    for base in resource_dirs() {
        pairs.push((base.join("whatsapp-node"), base.join(script_name)));
        pairs.push((base.join("whatsapp-node.exe"), base.join(script_name)));
    }
    pairs
}

fn try_spawn_dev_node_sidecar(port: u16) -> Result<u32, String> {
    #[cfg(debug_assertions)]
    {
        let script = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("sidecars")
            .join("whatsapp")
            .join("index.js");
        if !script.exists() {
            return Err(format!("dev sidecar script not found: {}", script.display()));
        }

        let mut cmd = Command::new("node");
        cmd.arg(script)
            .env("PORT", port.to_string())
            .current_dir(
                PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                    .join("sidecars")
                    .join("whatsapp"),
            );

        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }

        return cmd
            .spawn()
            .map(|child| child.id())
            .map_err(|e| format!("failed to spawn dev node sidecar: {}", e));
    }

    #[cfg(not(debug_assertions))]
    {
        let _ = port;
        Err("dev node sidecar fallback disabled in release".to_string())
    }
}

async fn ensure_whatsapp_sidecar_started() -> Option<u32> {
    let port = whatsapp_port();
    if sidecar_healthy(port).await {
        return None;
    }

    // 1) Preferred: bundled Node runtime + bundled sidecar script.
    for (node_path, script_path) in candidate_node_sidecar_pairs() {
        if node_path.exists() && script_path.exists() {
            let staged = stage_runtime_sidecar_files(&node_path, &script_path);
            let (run_node, run_script) = match staged {
                Ok(pair) => pair,
                Err(e) => {
                    eprintln!("[whatsapp-sidecar] {}", e);
                    continue;
                }
            };

            let pid = match spawn_sidecar_with_node(&run_node, &run_script, port) {
                Ok(pid) => pid,
                Err(e) => {
                    eprintln!("[whatsapp-sidecar] {}", e);
                    continue;
                }
            };

            if wait_for_sidecar_healthy(port, 12, 300).await {
                eprintln!(
                    "[whatsapp-sidecar] started via staged runtime {} {} (pid {})",
                    run_node.display(),
                    run_script.display(),
                    pid
                );
                return Some(pid);
            }

            terminate_sidecar_pid(pid);
        }
    }

    // 2) Fallback: bundled sidecar executable in installer/runtime layout.
    for p in candidate_sidecar_paths() {
        if p.exists() {
            let pid = match spawn_sidecar_exe(&p, port) {
                Ok(pid) => pid,
                Err(e) => {
                    eprintln!("[whatsapp-sidecar] {}", e);
                    continue;
                }
            };

            if wait_for_sidecar_healthy(port, 12, 300).await {
                eprintln!("[whatsapp-sidecar] started from {} (pid {})", p.display(), pid);
                return Some(pid);
            }

            terminate_sidecar_pid(pid);
        }
    }

    // 3) Dev fallback: `node sidecars/whatsapp/index.js`
    let pid = match try_spawn_dev_node_sidecar(port) {
        Ok(pid) => pid,
        Err(e) => {
            eprintln!("[whatsapp-sidecar] startup failed: {}", e);
            return None;
        }
    };

    if !wait_for_sidecar_healthy(port, 12, 300).await {
        eprintln!(
            "[whatsapp-sidecar] spawned fallback process but health check still failed on {}",
            port
        );
        terminate_sidecar_pid(pid);
        return None;
    }

    Some(pid)
}

fn main() {
    let sidecar_pid: Arc<Mutex<Option<u32>>> = Arc::new(Mutex::new(None));
    let sidecar_pid_setup = Arc::clone(&sidecar_pid);
    let sidecar_pid_exit = Arc::clone(&sidecar_pid);

    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(move |_app| {
            let sidecar_pid_setup = Arc::clone(&sidecar_pid_setup);
            tauri::async_runtime::spawn(async move {
                if let Some(pid) = ensure_whatsapp_sidecar_started().await {
                    if let Ok(mut slot) = sidecar_pid_setup.lock() {
                        *slot = Some(pid);
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            google::google_oauth_start,
            google::google_oauth_status,
            google::google_oauth_disconnect,
            google::gmail_search,
            google::gmail_get,
            google::gmail_draft,
            google::gmail_labels_create,
            google::gmail_labels_modify,
            google::calendar_events_list,
            google::calendar_events_create,
            llm::llm_call,
            ocr::ocr_extract_text,
            bookkeeping::csv_append_rows,
            telegram::telegram_send_message,
            telegram::telegram_get_updates,
            telegram::telegram_send_photo,
            whatsapp::whatsapp_status,
            whatsapp::whatsapp_qr,
            whatsapp::whatsapp_login,
            whatsapp::whatsapp_logout,
            whatsapp::whatsapp_send_message,
            whatsapp::whatsapp_get_inbox,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |_app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Ok(mut slot) = sidecar_pid_exit.lock() {
                    if let Some(pid) = slot.take() {
                        terminate_sidecar_pid(pid);
                    }
                }
            }
        });
}
