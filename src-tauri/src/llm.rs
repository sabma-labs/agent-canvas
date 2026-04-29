//! Routes OpenAI/Anthropic/DeepSeek/Gemini calls through Rust to bypass the WebKit CORS
//! lockdown on the Tauri origin. API key is passed per call, never persisted.

use anyhow::anyhow;
use reqwest::Client;
use serde_json::Value;

#[tauri::command]
pub async fn llm_call(
    provider: String,
    api_key: String,
    model: String,
    system: String,
    user: String,
) -> Result<Value, String> {
    async move {
        if api_key.trim().is_empty() {
            return Err(anyhow!("API key not set"));
        }
        let client = Client::new();

        let (text, tokens) = if provider == "anthropic" {
            let body = serde_json::json!({
                "model": model,
                "max_tokens": 1024,
                "system": system,
                "messages": [{ "role": "user", "content": user }],
            });
            let raw = client
                .post("https://api.anthropic.com/v1/messages")
                .header("x-api-key", api_key.trim())
                .header("anthropic-version", "2023-06-01")
                .json(&body)
                .send()
                .await?;
            let status = raw.status();
            let txt = raw.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!(
                    "Anthropic {} — {}",
                    status,
                    txt.chars().take(400).collect::<String>()
                ));
            }
            let res: Value = serde_json::from_str(&txt)?;
            let text = res
                .get("content")
                .and_then(|c| c.as_array())
                .and_then(|a| a.first())
                .and_then(|m| m.get("text"))
                .and_then(|t| t.as_str())
                .unwrap_or("")
                .to_string();
            let tokens = res
                .get("usage")
                .map(|u| {
                    u.get("input_tokens").and_then(|v| v.as_i64()).unwrap_or(0)
                        + u.get("output_tokens").and_then(|v| v.as_i64()).unwrap_or(0)
                })
                .unwrap_or(0);
            (text, tokens)
        } else if provider == "deepseek" {
            let body = serde_json::json!({
                "model": model,
                "messages": [
                    { "role": "system", "content": system },
                    { "role": "user", "content": user },
                ],
            });
            let raw = client
                .post("https://api.deepseek.com/chat/completions")
                .bearer_auth(api_key.trim())
                .json(&body)
                .send()
                .await?;
            let status = raw.status();
            let txt = raw.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!(
                    "DeepSeek {} — {}",
                    status,
                    txt.chars().take(400).collect::<String>()
                ));
            }
            let res: Value = serde_json::from_str(&txt)?;
            let text = res
                .get("choices")
                .and_then(|c| c.as_array())
                .and_then(|a| a.first())
                .and_then(|m| m.get("message"))
                .and_then(|m| m.get("content"))
                .and_then(|t| t.as_str())
                .unwrap_or("")
                .to_string();
            let tokens = res
                .get("usage")
                .map(|u| {
                    u.get("total_tokens").and_then(|v| v.as_i64()).unwrap_or(
                        u.get("prompt_tokens").and_then(|v| v.as_i64()).unwrap_or(0)
                            + u.get("completion_tokens")
                                .and_then(|v| v.as_i64())
                                .unwrap_or(0),
                    )
                })
                .unwrap_or(0);
            (text, tokens)
        } else if provider == "gemini" {
            let body = serde_json::json!({
                "systemInstruction": {
                    "parts": [{ "text": system }]
                },
                "contents": [
                    {
                        "role": "user",
                        "parts": [{ "text": user }]
                    }
                ]
            });
            let raw = client
                .post(format!(
                    "https://generativelanguage.googleapis.com/v1beta/models/{}:generateContent?key={}",
                    urlencoding::encode(model.trim()),
                    urlencoding::encode(api_key.trim())
                ))
                .json(&body)
                .send()
                .await?;
            let status = raw.status();
            let txt = raw.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!(
                    "Gemini {} — {}",
                    status,
                    txt.chars().take(400).collect::<String>()
                ));
            }
            let res: Value = serde_json::from_str(&txt)?;
            let text = res
                .get("candidates")
                .and_then(|c| c.as_array())
                .and_then(|a| a.first())
                .and_then(|m| m.get("content"))
                .and_then(|c| c.get("parts"))
                .and_then(|p| p.as_array())
                .map(|parts| {
                    parts
                        .iter()
                        .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                        .collect::<Vec<_>>()
                        .join("")
                })
                .unwrap_or_default();
            let tokens = res
                .get("usageMetadata")
                .map(|u| {
                    u.get("totalTokenCount").and_then(|v| v.as_i64()).unwrap_or(
                        u.get("promptTokenCount").and_then(|v| v.as_i64()).unwrap_or(0)
                            + u.get("candidatesTokenCount")
                                .and_then(|v| v.as_i64())
                                .unwrap_or(0),
                    )
                })
                .unwrap_or(0);
            (text, tokens)
        } else {
            let body = serde_json::json!({
                "model": model,
                "messages": [
                    { "role": "system", "content": system },
                    { "role": "user", "content": user },
                ],
            });
            let raw = client
                .post("https://api.openai.com/v1/chat/completions")
                .bearer_auth(api_key.trim())
                .json(&body)
                .send()
                .await?;
            let status = raw.status();
            let txt = raw.text().await.unwrap_or_default();
            if !status.is_success() {
                return Err(anyhow!(
                    "OpenAI {} — {}",
                    status,
                    txt.chars().take(400).collect::<String>()
                ));
            }
            let res: Value = serde_json::from_str(&txt)?;
            let text = res
                .get("choices")
                .and_then(|c| c.as_array())
                .and_then(|a| a.first())
                .and_then(|m| m.get("message"))
                .and_then(|m| m.get("content"))
                .and_then(|t| t.as_str())
                .unwrap_or("")
                .to_string();
            let tokens = res
                .get("usage")
                .and_then(|u| u.get("total_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            (text, tokens)
        };

        Ok(serde_json::json!({ "text": text, "tokens": tokens }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}
