//! Google OAuth (PKCE + loopback redirect) and Gmail/Calendar API calls.
//! Tokens live in a 0600 file under app-data — keychain ACLs break on
//! unsigned dev rebuilds.

use anyhow::{anyhow, Result};
use base64::Engine;
use chrono::{DateTime, Duration, Utc};
use reqwest::Client;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;

const APP_DATA_DIR: &str = "agentcanvas";
const TOKEN_FILE: &str = "google_token.json";
const SCOPES: &str = "https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/calendar.events openid email";

#[derive(Serialize, Deserialize, Clone)]
struct TokenBundle {
    access_token: String,
    refresh_token: String,
    expires_at: DateTime<Utc>,
    email: String,
    scopes: String,
    client_id: String,
    /// Google's Desktop OAuth clients still require this in the token exchange,
    /// even though PKCE is also used. Stored alongside the refresh token so we
    /// can refresh without prompting the user again.
    client_secret: String,
}

fn token_path() -> Result<PathBuf> {
    let base = dirs::data_local_dir()
        .ok_or_else(|| anyhow!("could not resolve OS data directory"))?;
    let dir = base.join(APP_DATA_DIR);
    fs::create_dir_all(&dir).map_err(|e| anyhow!("create {}: {e}", dir.display()))?;
    Ok(dir.join(TOKEN_FILE))
}

fn save_bundle(b: &TokenBundle) -> Result<()> {
    let path = token_path()?;
    let json = serde_json::to_string(b)?;
    fs::write(&path, json).map_err(|e| anyhow!("write {}: {e}", path.display()))?;
    // Best-effort: tighten file permissions on Unix (0600 — rw for owner only).
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&path, fs::Permissions::from_mode(0o600));
    }
    Ok(())
}

fn load_bundle() -> Result<Option<TokenBundle>> {
    let path = token_path()?;
    if !path.exists() {
        return Ok(None);
    }
    let s = fs::read_to_string(&path).map_err(|e| anyhow!("read {}: {e}", path.display()))?;
    if s.trim().is_empty() {
        return Ok(None);
    }
    Ok(Some(serde_json::from_str(&s)?))
}

fn delete_bundle() -> Result<()> {
    let path = token_path()?;
    if path.exists() {
        fs::remove_file(&path).map_err(|e| anyhow!("delete {}: {e}", path.display()))?;
    }
    Ok(())
}

fn pkce_challenge(verifier: &str) -> String {
    let hash = Sha256::digest(verifier.as_bytes());
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(hash)
}

fn random_verifier() -> String {
    use rand::RngCore;
    let mut bytes = [0u8; 64];
    rand::thread_rng().fill_bytes(&mut bytes);
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

#[tauri::command]
pub async fn google_oauth_start(
    client_id: String,
    client_secret: String,
) -> Result<(), String> {
    async move {
        let client_id = client_id.trim().to_string();
        let client_secret = client_secret.trim().to_string();
        if client_id.is_empty() {
            return Err(anyhow!("Google OAuth Client ID required"));
        }
        if client_secret.is_empty() {
            return Err(anyhow!("Google OAuth Client Secret required"));
        }

        let verifier = random_verifier();
        let challenge = pkce_challenge(&verifier);

        let server = tiny_http::Server::http("127.0.0.1:0")
            .map_err(|e| anyhow!("loopback bind failed: {e}"))?;
        let port = match server.server_addr() {
            tiny_http::ListenAddr::IP(sa) => sa.port(),
            #[allow(unreachable_patterns)]
            _ => return Err(anyhow!("listener is not on an IP address")),
        };
        let redirect_uri = format!("http://127.0.0.1:{}", port);

        let auth_url = format!(
            "https://accounts.google.com/o/oauth2/v2/auth?\
             client_id={}&redirect_uri={}&response_type=code&scope={}&\
             code_challenge={}&code_challenge_method=S256&access_type=offline&prompt=consent",
            urlencoding::encode(&client_id),
            urlencoding::encode(&redirect_uri),
            urlencoding::encode(SCOPES),
            urlencoding::encode(&challenge),
        );

        open::that(&auth_url).map_err(|e| anyhow!("could not open browser: {e}"))?;

        let code = tokio::task::spawn_blocking(move || -> Result<String> {
            let timeout = std::time::Duration::from_secs(300);
            match server.recv_timeout(timeout)? {
                Some(req) => {
                    let raw_url = req.url().to_string();
                    let parsed = url::Url::parse(&format!("http://x{}", raw_url))
                        .map_err(|e| anyhow!("parse callback url: {e}"))?;
                    let mut code_param: Option<String> = None;
                    let mut error_param: Option<String> = None;
                    for (k, v) in parsed.query_pairs() {
                        match k.as_ref() {
                            "code" => code_param = Some(v.into_owned()),
                            "error" => error_param = Some(v.into_owned()),
                            _ => {}
                        }
                    }
                    let body = if let Some(e) = error_param.as_ref() {
                        format!(
                            "<html><body style=\"font-family:system-ui;padding:40px;text-align:center\">\
                             <h2>Authorization failed</h2><p style=\"color:#b91c1c\">{}</p>\
                             <p style=\"color:#666\">You can close this window.</p></body></html>",
                            e
                        )
                    } else if code_param.is_some() {
                        "<html><body style=\"font-family:system-ui;padding:40px;text-align:center\">\
                         <h2>Connected to Google</h2>\
                         <p style=\"color:#666\">You can close this window and return to AgentCanvas.</p>\
                         </body></html>"
                            .to_string()
                    } else {
                        "<html><body><h2>Unexpected callback</h2></body></html>".to_string()
                    };
                    let resp = tiny_http::Response::from_string(body).with_header(
                        tiny_http::Header::from_bytes(&b"Content-Type"[..], &b"text/html; charset=utf-8"[..])
                            .unwrap(),
                    );
                    let _ = req.respond(resp);
                    if let Some(e) = error_param {
                        return Err(anyhow!("OAuth error: {e}"));
                    }
                    code_param.ok_or_else(|| anyhow!("callback missing 'code' parameter"))
                }
                None => Err(anyhow!("OAuth timed out waiting for browser callback")),
            }
        })
        .await
        .map_err(|e| anyhow!("blocking task join: {e}"))??;

        // Google's Desktop OAuth requires BOTH client_secret and PKCE verifier.
        let client = Client::new();
        let raw = client
            .post("https://oauth2.googleapis.com/token")
            .form(&[
                ("client_id", client_id.as_str()),
                ("client_secret", client_secret.as_str()),
                ("code", code.as_str()),
                ("redirect_uri", redirect_uri.as_str()),
                ("grant_type", "authorization_code"),
                ("code_verifier", verifier.as_str()),
            ])
            .send()
            .await?;
        let status = raw.status();
        let body = raw.text().await.unwrap_or_default();
        if !status.is_success() {
            return Err(anyhow!(
                "token exchange {} from Google: {}",
                status,
                body.chars().take(400).collect::<String>()
            ));
        }
        let token_res: Value = serde_json::from_str(&body)
            .map_err(|e| anyhow!("could not parse token response: {e}; body: {}", body.chars().take(200).collect::<String>()))?;

        let access_token = token_res
            .get("access_token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("no access_token in token response"))?
            .to_string();
        let refresh_token = token_res
            .get("refresh_token")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("no refresh_token returned — disconnect, then reconnect to force consent"))?
            .to_string();
        let expires_in = token_res.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);
        let scope = token_res
            .get("scope")
            .and_then(|v| v.as_str())
            .unwrap_or(SCOPES)
            .to_string();

        let email = match client
            .get("https://openidconnect.googleapis.com/v1/userinfo")
            .bearer_auth(&access_token)
            .send()
            .await
        {
            Ok(r) if r.status().is_success() => r
                .json::<Value>()
                .await
                .ok()
                .and_then(|v| v.get("email").and_then(|e| e.as_str()).map(|s| s.to_string()))
                .unwrap_or_default(),
            _ => String::new(),
        };

        save_bundle(&TokenBundle {
            access_token,
            refresh_token,
            expires_at: Utc::now() + Duration::seconds(expires_in.saturating_sub(60)),
            email,
            scopes: scope,
            client_id,
            client_secret,
        })?;
        Ok(())
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

#[derive(Serialize)]
pub struct StatusOut {
    connected: bool,
    email: Option<String>,
    scopes: Option<String>,
}

#[tauri::command]
pub fn google_oauth_status() -> Result<StatusOut, String> {
    match load_bundle().map_err(|e| e.to_string())? {
        Some(b) => Ok(StatusOut {
            connected: true,
            email: Some(b.email),
            scopes: Some(b.scopes),
        }),
        None => Ok(StatusOut {
            connected: false,
            email: None,
            scopes: None,
        }),
    }
}

#[tauri::command]
pub async fn google_oauth_disconnect() -> Result<(), String> {
    if let Ok(Some(b)) = load_bundle() {
        // Best-effort revoke at Google
        let _ = Client::new()
            .post(format!(
                "https://oauth2.googleapis.com/revoke?token={}",
                urlencoding::encode(&b.refresh_token)
            ))
            .send()
            .await;
    }
    delete_bundle().map_err(|e| e.to_string())
}

async fn get_access_token() -> Result<String> {
    let mut bundle =
        load_bundle()?.ok_or_else(|| anyhow!("Google not connected"))?;
    if Utc::now() < bundle.expires_at {
        return Ok(bundle.access_token);
    }
    let client = Client::new();
    let raw = client
        .post("https://oauth2.googleapis.com/token")
        .form(&[
            ("client_id", bundle.client_id.as_str()),
            ("client_secret", bundle.client_secret.as_str()),
            ("refresh_token", bundle.refresh_token.as_str()),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await?;
    let status = raw.status();
    let body = raw.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(anyhow!(
            "token refresh {} from Google: {}",
            status,
            body.chars().take(400).collect::<String>()
        ));
    }
    let res: Value = serde_json::from_str(&body)
        .map_err(|e| anyhow!("could not parse refresh response: {e}"))?;
    let access_token = res
        .get("access_token")
        .and_then(|v| v.as_str())
        .ok_or_else(|| anyhow!("no access_token in refresh response"))?
        .to_string();
    let expires_in = res.get("expires_in").and_then(|v| v.as_i64()).unwrap_or(3600);
    bundle.access_token = access_token.clone();
    bundle.expires_at = Utc::now() + Duration::seconds(expires_in.saturating_sub(60));
    if let Some(rt) = res.get("refresh_token").and_then(|v| v.as_str()) {
        bundle.refresh_token = rt.to_string();
    }
    save_bundle(&bundle)?;
    Ok(access_token)
}

async fn google_get(url: &str) -> Result<Value> {
    let token = get_access_token().await?;
    let res = Client::new().get(url).bearer_auth(&token).send().await?;
    if !res.status().is_success() {
        let status = res.status();
        let txt = res.text().await.unwrap_or_default();
        return Err(anyhow!("{}: {}", status, txt.chars().take(300).collect::<String>()));
    }
    Ok(res.json().await?)
}

async fn google_post(url: &str, body: Value) -> Result<Value> {
    let token = get_access_token().await?;
    let res = Client::new()
        .post(url)
        .bearer_auth(&token)
        .json(&body)
        .send()
        .await?;
    if !res.status().is_success() {
        let status = res.status();
        let txt = res.text().await.unwrap_or_default();
        return Err(anyhow!("{}: {}", status, txt.chars().take(300).collect::<String>()));
    }
    Ok(res.json().await?)
}

fn decode_b64url(s: &str) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(s.trim_end_matches('='))
        .ok()
        .and_then(|b| String::from_utf8(b).ok())
        .unwrap_or_default()
}

fn extract_text(payload: &Value) -> String {
    if let Some(parts) = payload.get("parts").and_then(|p| p.as_array()) {
        // text/plain wins
        for p in parts {
            if p.get("mimeType").and_then(|m| m.as_str()) == Some("text/plain") {
                if let Some(d) = p.get("body").and_then(|b| b.get("data")).and_then(|d| d.as_str()) {
                    return decode_b64url(d);
                }
            }
        }
        for p in parts {
            let t = extract_text(p);
            if !t.is_empty() {
                return t;
            }
        }
    }
    if let Some(mime) = payload.get("mimeType").and_then(|m| m.as_str()) {
        if mime == "text/plain" || mime == "text/html" {
            if let Some(d) = payload.get("body").and_then(|b| b.get("data")).and_then(|d| d.as_str()) {
                return decode_b64url(d);
            }
        }
    }
    String::new()
}

fn header_map(payload: &Value) -> HashMap<String, String> {
    let mut h = HashMap::new();
    if let Some(arr) = payload.get("headers").and_then(|h| h.as_array()) {
        for entry in arr {
            let n = entry.get("name").and_then(|v| v.as_str()).unwrap_or("");
            let v = entry.get("value").and_then(|v| v.as_str()).unwrap_or("");
            if !n.is_empty() {
                h.insert(n.to_string(), v.to_string());
            }
        }
    }
    h
}

#[tauri::command]
pub async fn gmail_search(query: String, max_results: Option<u32>) -> Result<Value, String> {
    async move {
        let max = max_results.unwrap_or(10).clamp(1, 50);
        let url = format!(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages?q={}&maxResults={}",
            urlencoding::encode(&query),
            max
        );
        let list = google_get(&url).await?;
        let ids: Vec<String> = list
            .get("messages")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|m| m.get("id").and_then(|i| i.as_str()).map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();

        let mut messages = Vec::new();
        for id in ids {
            let mu = format!(
                "https://gmail.googleapis.com/gmail/v1/users/me/messages/{}?format=metadata\
                 &metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date",
                urlencoding::encode(&id)
            );
            if let Ok(md) = google_get(&mu).await {
                let payload = md.get("payload").cloned().unwrap_or(Value::Null);
                let h = header_map(&payload);
                messages.push(serde_json::json!({
                    "id": id,
                    "threadId": md.get("threadId"),
                    "from": h.get("From").cloned().unwrap_or_default(),
                    "subject": h.get("Subject").cloned().unwrap_or_default(),
                    "date": h.get("Date").cloned().unwrap_or_default(),
                    "snippet": md.get("snippet").and_then(|s| s.as_str()).unwrap_or(""),
                    "labelIds": md.get("labelIds").cloned().unwrap_or(Value::Array(vec![])),
                }));
            }
        }
        Ok(serde_json::json!({ "messages": messages }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

#[tauri::command]
pub async fn gmail_get(message_id: String) -> Result<Value, String> {
    async move {
        let url = format!(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/{}?format=full",
            urlencoding::encode(&message_id)
        );
        let md = google_get(&url).await?;
        let payload = md.get("payload").cloned().unwrap_or(Value::Null);
        let h = header_map(&payload);
        Ok(serde_json::json!({
            "id": md.get("id"),
            "threadId": md.get("threadId"),
            "from": h.get("From").cloned().unwrap_or_default(),
            "to": h.get("To").cloned().unwrap_or_default(),
            "subject": h.get("Subject").cloned().unwrap_or_default(),
            "date": h.get("Date").cloned().unwrap_or_default(),
            "body": extract_text(&payload),
            "snippet": md.get("snippet"),
            "labelIds": md.get("labelIds"),
            "messageIdHeader": h.get("Message-ID")
                .or_else(|| h.get("Message-Id"))
                .cloned()
                .unwrap_or_default(),
        }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

#[tauri::command]
pub async fn gmail_draft(payload: Value) -> Result<Value, String> {
    async move {
        let to = payload
            .get("to")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("'to' required"))?;
        let subject = payload
            .get("subject")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("'subject' required"))?;
        let body = payload
            .get("body")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("'body' required"))?;
        let thread_id = payload.get("threadId").and_then(|v| v.as_str());
        let in_reply_to = payload.get("inReplyTo").and_then(|v| v.as_str());

        let mut headers = vec![
            format!("To: {}", to),
            format!("Subject: {}", subject),
            "Content-Type: text/plain; charset=\"UTF-8\"".to_string(),
            "MIME-Version: 1.0".to_string(),
        ];
        if let Some(rt) = in_reply_to {
            headers.push(format!("In-Reply-To: {}", rt));
            headers.push(format!("References: {}", rt));
        }
        let raw_msg = format!("{}\r\n\r\n{}", headers.join("\r\n"), body);
        let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(raw_msg.as_bytes());

        let mut message = serde_json::json!({ "raw": raw });
        if let Some(tid) = thread_id {
            message["threadId"] = Value::String(tid.to_string());
        }
        let req = serde_json::json!({ "message": message });
        let res = google_post("https://gmail.googleapis.com/gmail/v1/users/me/drafts", req).await?;
        Ok(serde_json::json!({
            "id": res.get("id"),
            "messageId": res.get("message").and_then(|m| m.get("id")),
            "threadId": res.get("message").and_then(|m| m.get("threadId")),
        }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

#[tauri::command]
pub async fn gmail_labels_create(name: String) -> Result<Value, String> {
    async move {
        let body = serde_json::json!({
            "name": name,
            "labelListVisibility": "labelShow",
            "messageListVisibility": "show",
        });
        let res = google_post("https://gmail.googleapis.com/gmail/v1/users/me/labels", body).await?;
        Ok(serde_json::json!({ "id": res.get("id"), "name": res.get("name") }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

#[tauri::command]
pub async fn gmail_labels_modify(payload: Value) -> Result<Value, String> {
    async move {
        let message_id = payload
            .get("messageId")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("messageId required"))?
            .to_string();
        let add_names: Vec<String> = payload
            .get("addLabelNames")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|s| s.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        let remove_names: Vec<String> = payload
            .get("removeLabelNames")
            .and_then(|v| v.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|s| s.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        let create_missing = payload
            .get("createMissing")
            .and_then(|v| v.as_bool())
            .unwrap_or(true);

        let labels = google_get("https://gmail.googleapis.com/gmail/v1/users/me/labels").await?;
        let mut name_to_id: HashMap<String, String> = HashMap::new();
        if let Some(arr) = labels.get("labels").and_then(|l| l.as_array()) {
            for l in arr {
                let n = l.get("name").and_then(|v| v.as_str()).unwrap_or("");
                let i = l.get("id").and_then(|v| v.as_str()).unwrap_or("");
                if !n.is_empty() && !i.is_empty() {
                    name_to_id.insert(n.to_string(), i.to_string());
                }
            }
        }

        let mut add_ids: Vec<String> = Vec::new();
        for n in &add_names {
            if let Some(id) = name_to_id.get(n) {
                add_ids.push(id.clone());
            } else if create_missing {
                let body = serde_json::json!({
                    "name": n,
                    "labelListVisibility": "labelShow",
                    "messageListVisibility": "show",
                });
                let res = google_post("https://gmail.googleapis.com/gmail/v1/users/me/labels", body)
                    .await?;
                if let Some(id) = res.get("id").and_then(|i| i.as_str()) {
                    add_ids.push(id.to_string());
                    name_to_id.insert(n.clone(), id.to_string());
                }
            }
        }
        let mut remove_ids: Vec<String> = Vec::new();
        for n in &remove_names {
            if let Some(id) = name_to_id.get(n) {
                remove_ids.push(id.clone());
            }
        }

        let url = format!(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/{}/modify",
            urlencoding::encode(&message_id)
        );
        let body = serde_json::json!({ "addLabelIds": add_ids, "removeLabelIds": remove_ids });
        let _ = google_post(&url, body).await?;
        Ok(serde_json::json!({
            "ok": true,
            "addedIds": add_ids,
            "removedIds": remove_ids
        }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

#[tauri::command]
pub async fn calendar_events_list(payload: Value) -> Result<Value, String> {
    async move {
        let time_min = payload
            .get("timeMin")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("timeMin required"))?;
        let time_max = payload
            .get("timeMax")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("timeMax required"))?;
        let cal_id = payload
            .get("calendarId")
            .and_then(|v| v.as_str())
            .unwrap_or("primary");

        let url = format!(
            "https://www.googleapis.com/calendar/v3/calendars/{}/events?timeMin={}&timeMax={}\
             &singleEvents=true&orderBy=startTime",
            urlencoding::encode(cal_id),
            urlencoding::encode(time_min),
            urlencoding::encode(time_max),
        );
        let data = google_get(&url).await?;
        let events: Vec<Value> = data
            .get("items")
            .and_then(|i| i.as_array())
            .map(|arr| {
                arr.iter()
                    .map(|e| {
                        serde_json::json!({
                            "id": e.get("id"),
                            "summary": e.get("summary"),
                            "start": e.get("start"),
                            "end": e.get("end"),
                            "htmlLink": e.get("htmlLink"),
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        Ok(serde_json::json!({ "events": events }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}

#[tauri::command]
pub async fn calendar_events_create(payload: Value) -> Result<Value, String> {
    async move {
        let cal_id = payload
            .get("calendarId")
            .and_then(|v| v.as_str())
            .unwrap_or("primary")
            .to_string();
        let url = format!(
            "https://www.googleapis.com/calendar/v3/calendars/{}/events",
            urlencoding::encode(&cal_id)
        );
        let data = google_post(&url, payload).await?;
        Ok(serde_json::json!({
            "id": data.get("id"),
            "htmlLink": data.get("htmlLink"),
            "status": data.get("status"),
        }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}
