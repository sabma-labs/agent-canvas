use anyhow::{anyhow, Result};
use reqwest::Client;
use serde_json::Value;

const API: &str = "https://api.telegram.org";

fn ensure_token(token: &str) -> Result<()> {
    if token.trim().is_empty() {
        return Err(anyhow!("Telegram bot token is empty"));
    }
    Ok(())
}

async fn post(token: &str, method: &str, body: Value) -> Result<Value> {
    ensure_token(token)?;
    let url = format!("{}/bot{}/{}", API, token.trim(), method);
    let res = Client::new().post(&url).json(&body).send().await?;
    let status = res.status();
    let txt = res.text().await.unwrap_or_default();
    if !status.is_success() {
        return Err(anyhow!(
            "Telegram {} on {}: {}",
            status,
            method,
            txt.chars().take(300).collect::<String>()
        ));
    }
    let v: Value = serde_json::from_str(&txt)?;
    if v.get("ok").and_then(|o| o.as_bool()) != Some(true) {
        return Err(anyhow!(
            "Telegram returned ok=false: {}",
            txt.chars().take(300).collect::<String>()
        ));
    }
    Ok(v.get("result").cloned().unwrap_or(Value::Null))
}

#[tauri::command]
pub async fn telegram_send_message(
    token: String,
    payload: Value,
) -> Result<Value, String> {
    let chat_id = payload
        .get("chatId")
        .or_else(|| payload.get("chat_id"))
        .cloned()
        .ok_or("chatId required (number or @username)")?;
    let text = payload
        .get("text")
        .and_then(|v| v.as_str())
        .ok_or("text required")?
        .to_string();
    let mut body = serde_json::json!({ "chat_id": chat_id, "text": text });
    if let Some(parse) = payload.get("parseMode").and_then(|v| v.as_str()) {
        body["parse_mode"] = Value::String(parse.to_string());
    }
    if let Some(rid) = payload.get("replyToMessageId").and_then(|v| v.as_i64()) {
        body["reply_to_message_id"] = serde_json::json!(rid);
    }
    post(&token, "sendMessage", body).await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn telegram_get_updates(
    token: String,
    payload: Value,
) -> Result<Value, String> {
    let mut body = serde_json::json!({});
    if let Some(o) = payload.get("offset").and_then(|v| v.as_i64()) {
        body["offset"] = serde_json::json!(o);
    }
    if let Some(l) = payload.get("limit").and_then(|v| v.as_i64()) {
        body["limit"] = serde_json::json!(l.clamp(1, 100));
    }
    if let Some(t) = payload.get("timeout").and_then(|v| v.as_i64()) {
        body["timeout"] = serde_json::json!(t.clamp(0, 50));
    }
    post(&token, "getUpdates", body)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn telegram_send_photo(
    token: String,
    payload: Value,
) -> Result<Value, String> {
    let chat_id = payload
        .get("chatId")
        .or_else(|| payload.get("chat_id"))
        .cloned()
        .ok_or("chatId required")?;
    let photo = payload
        .get("photo")
        .and_then(|v| v.as_str())
        .ok_or("photo required (URL or file_id)")?
        .to_string();
    let mut body = serde_json::json!({ "chat_id": chat_id, "photo": photo });
    if let Some(c) = payload.get("caption").and_then(|v| v.as_str()) {
        body["caption"] = Value::String(c.to_string());
    }
    post(&token, "sendPhoto", body)
        .await
        .map_err(|e| e.to_string())
}
