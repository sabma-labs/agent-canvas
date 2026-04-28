//! Proxies HTTP calls to the Baileys sidecar running on localhost.

use anyhow::{anyhow, Result};
use reqwest::Client;
use serde_json::Value;
use std::time::Duration;

fn base_url(port: u16) -> String {
    format!("http://127.0.0.1:{}", port)
}

async fn sidecar_get(port: u16, path: &str) -> Result<Value> {
    let url = format!("{}{}", base_url(port), path);
    let res = Client::new()
        .get(&url)
        .timeout(Duration::from_secs(10))
        .send()
        .await
        .map_err(|e| anyhow!("WhatsApp sidecar unreachable on port {}: {}", port, e))?;
    let status = res.status();
    let text = res.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(anyhow!(
            "sidecar {} on {}: {}",
            status,
            path,
            text.chars().take(300).collect::<String>()
        ));
    }
    Ok(serde_json::from_str(&text).unwrap_or(Value::Null))
}

async fn sidecar_post(port: u16, path: &str, body: Value) -> Result<Value> {
    let url = format!("{}{}", base_url(port), path);
    let res = Client::new()
        .post(&url)
        .json(&body)
        .timeout(Duration::from_secs(15))
        .send()
        .await
        .map_err(|e| anyhow!("WhatsApp sidecar unreachable on port {}: {}", port, e))?;
    let status = res.status();
    let text = res.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(anyhow!(
            "sidecar {} on {}: {}",
            status,
            path,
            text.chars().take(300).collect::<String>()
        ));
    }
    Ok(serde_json::from_str(&text).unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn whatsapp_status(port: u16) -> Result<Value, String> {
    sidecar_get(port, "/status").await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn whatsapp_qr(port: u16) -> Result<Value, String> {
    // 404 when nothing pending — surface as { qr: null }
    let url = format!("{}/qr", base_url(port));
    let res = Client::new()
        .get(&url)
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|e| format!("sidecar unreachable: {}", e))?;
    if res.status() == reqwest::StatusCode::NOT_FOUND {
        return Ok(serde_json::json!({ "qr": null }));
    }
    if !res.status().is_success() {
        return Err(format!("/qr {}", res.status()));
    }
    let v: Value = res.json().await.map_err(|e| e.to_string())?;
    Ok(v)
}

#[tauri::command]
pub async fn whatsapp_login(port: u16) -> Result<Value, String> {
    sidecar_post(port, "/login", Value::Null).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn whatsapp_logout(port: u16) -> Result<Value, String> {
    sidecar_post(port, "/logout", Value::Null).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn whatsapp_send_message(port: u16, payload: Value) -> Result<Value, String> {
    let jid = payload.get("jid").and_then(|v| v.as_str()).unwrap_or("").trim();
    let text = payload.get("text").and_then(|v| v.as_str()).unwrap_or("").trim();
    if jid.is_empty() {
        return Err("jid is empty".to_string());
    }
    if text.is_empty() {
        return Err("text is empty".to_string());
    }
    sidecar_post(
        port,
        "/send",
        serde_json::json!({ "jid": jid, "text": text }),
    )
    .await
    .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn whatsapp_get_inbox(port: u16, payload: Value) -> Result<Value, String> {
    let since = payload
        .get("since")
        .and_then(|v| v.as_i64())
        .unwrap_or(0);
    let limit = payload
        .get("limit")
        .and_then(|v| v.as_i64())
        .unwrap_or(50);
    let jid = payload.get("jid").and_then(|v| v.as_str());
    // Default: only fromMe messages (commands you typed yourself).
    // Pass includeFromOthers: true to also include messages from other people.
    let include_from_others = payload
        .get("includeFromOthers")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let mut path = format!("/messages/inbox?since={}&limit={}", since, limit);
    if include_from_others {
        path.push_str("&includeFromOthers=true");
    }
    if let Some(j) = jid {
        path.push_str(&format!("&jid={}", urlencoding::encode(j)));
    }
    sidecar_get(port, &path).await.map_err(|e| e.to_string())
}
