use anyhow::{anyhow, Result};
use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use reqwest::Client;
use serde_json::Value;

fn parse_data_url(input: &str) -> Option<(String, String)> {
    if !input.starts_with("data:") {
        return None;
    }
    let comma = input.find(',')?;
    let head = &input[..comma];
    let data = &input[comma + 1..];

    let mime = head
        .strip_prefix("data:")
        .and_then(|v| v.split(';').next())
        .filter(|v| !v.is_empty())
        .unwrap_or("image/png")
        .to_string();

    if head.contains(";base64") {
        Some((mime, data.to_string()))
    } else {
        let encoded = STANDARD.encode(data.as_bytes());
        Some((mime, encoded))
    }
}

fn guess_mime_from_path(path: &str) -> Option<String> {
    let lower = path.to_ascii_lowercase();
    if lower.ends_with(".png") {
        return Some("image/png".to_string());
    }
    if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        return Some("image/jpeg".to_string());
    }
    if lower.ends_with(".webp") {
        return Some("image/webp".to_string());
    }
    if lower.ends_with(".gif") {
        return Some("image/gif".to_string());
    }
    if lower.ends_with(".bmp") {
        return Some("image/bmp".to_string());
    }
    if lower.ends_with(".tif") || lower.ends_with(".tiff") {
        return Some("image/tiff".to_string());
    }
    None
}

async fn load_image_as_base64(payload: &Value) -> Result<(String, String, String)> {
    if let Some(raw) = payload.get("imageBase64").and_then(|v| v.as_str()) {
        if raw.trim().is_empty() {
            return Err(anyhow!("imageBase64 is empty"));
        }

        if let Some((mime, b64)) = parse_data_url(raw.trim()) {
            return Ok((mime, b64, "imageBase64:data-url".to_string()));
        }

        let mime = payload
            .get("mimeType")
            .and_then(|v| v.as_str())
            .unwrap_or("image/png")
            .to_string();
        return Ok((mime, raw.trim().to_string(), "imageBase64".to_string()));
    }

    if let Some(path) = payload.get("localPath").and_then(|v| v.as_str()) {
        if path.trim().is_empty() {
            return Err(anyhow!("localPath is empty"));
        }
        let bytes = std::fs::read(path.trim())
            .map_err(|e| anyhow!("failed to read localPath {}: {}", path.trim(), e))?;
        if bytes.is_empty() {
            return Err(anyhow!("localPath points to an empty file"));
        }
        let b64 = STANDARD.encode(bytes);
        let mime = payload
            .get("mimeType")
            .and_then(|v| v.as_str())
            .map(|v| v.to_string())
            .or_else(|| guess_mime_from_path(path.trim()))
            .unwrap_or_else(|| "image/png".to_string());
        return Ok((mime, b64, "localPath".to_string()));
    }

    if let Some(url) = payload.get("imageUrl").and_then(|v| v.as_str()) {
        if url.trim().is_empty() {
            return Err(anyhow!("imageUrl is empty"));
        }
        if let Some((mime, b64)) = parse_data_url(url.trim()) {
            return Ok((mime, b64, "imageUrl:data-url".to_string()));
        }

        let client = Client::new();
        let resp = client.get(url.trim()).send().await?;
        let status = resp.status();
        if !status.is_success() {
            return Err(anyhow!("failed to download imageUrl: HTTP {}", status));
        }

        let content_type = resp
            .headers()
            .get(reqwest::header::CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .unwrap_or("")
            .to_string();

        let bytes = resp.bytes().await?;
        if bytes.is_empty() {
            return Err(anyhow!("imageUrl returned empty content"));
        }

        let mime = payload
            .get("mimeType")
            .and_then(|v| v.as_str())
            .map(|v| v.to_string())
            .or_else(|| {
                if content_type.starts_with("image/") {
                    Some(content_type.clone())
                } else {
                    None
                }
            })
            .or_else(|| guess_mime_from_path(url.trim()))
            .unwrap_or_else(|| "image/png".to_string());

        let b64 = STANDARD.encode(bytes);
        return Ok((mime, b64, "imageUrl".to_string()));
    }

    Err(anyhow!(
        "OCR input missing: provide imageUrl, imageBase64, or localPath"
    ))
}

fn extract_openai_text(res: &Value) -> String {
    res.get("choices")
        .and_then(|c| c.as_array())
        .and_then(|a| a.first())
        .and_then(|m| m.get("message"))
        .and_then(|m| m.get("content"))
        .and_then(|t| t.as_str())
        .unwrap_or("")
        .to_string()
}

fn extract_anthropic_text(res: &Value) -> String {
    res.get("content")
        .and_then(|c| c.as_array())
        .map(|parts| {
            parts
                .iter()
                .filter_map(|p| p.get("text").and_then(|t| t.as_str()))
                .collect::<Vec<_>>()
                .join("")
        })
        .unwrap_or_default()
}

fn extract_gemini_text(res: &Value) -> String {
    res.get("candidates")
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
        .unwrap_or_default()
}

fn truncate_json(v: &Value, limit: usize) -> String {
    let s = serde_json::to_string(v).unwrap_or_else(|_| "<failed to serialize>".to_string());
    s.chars().take(limit).collect::<String>()
}

#[tauri::command]
pub async fn ocr_extract_text(
    provider: String,
    api_key: String,
    model: String,
    payload: Value,
) -> Result<Value, String> {
    async move {
        if api_key.trim().is_empty() {
            return Err(anyhow!("API key not set"));
        }

        let prompt = payload
            .get("prompt")
            .and_then(|v| v.as_str())
            .filter(|v| !v.trim().is_empty())
            .unwrap_or("Extract all readable text from this image. Keep line breaks and preserve ordering.")
            .to_string();

        let (mime_type, b64, input_kind) = load_image_as_base64(&payload).await?;
        let data_url = format!("data:{};base64,{}", mime_type, b64);
        let client = Client::new();

        let provider_trimmed = provider.trim().to_ascii_lowercase();
        let (text, tokens) = if provider_trimmed == "anthropic" {
            let body = serde_json::json!({
                "model": model,
                "max_tokens": 1024,
                "messages": [{
                    "role": "user",
                    "content": [
                        {
                            "type": "image",
                            "source": {
                                "type": "base64",
                                "media_type": mime_type,
                                "data": b64
                            }
                        },
                        {
                            "type": "text",
                            "text": prompt
                        }
                    ]
                }]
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
            let tokens = res
                .get("usage")
                .map(|u| {
                    u.get("input_tokens").and_then(|v| v.as_i64()).unwrap_or(0)
                        + u.get("output_tokens").and_then(|v| v.as_i64()).unwrap_or(0)
                })
                .unwrap_or(0);
            let text = extract_anthropic_text(&res);
            if text.trim().is_empty() {
                return Err(anyhow!(
                    "Anthropic returned empty OCR text. Response snippet: {}",
                    truncate_json(&res, 500)
                ));
            }
            (text, tokens)
        } else if provider_trimmed == "gemini" {
            let body = serde_json::json!({
                "contents": [{
                    "role": "user",
                    "parts": [
                        { "text": prompt },
                        { "inlineData": { "mimeType": mime_type, "data": b64 } }
                    ]
                }]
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
            let text = extract_gemini_text(&res);
            if text.trim().is_empty() {
                let block = res
                    .get("promptFeedback")
                    .and_then(|p| p.get("blockReason"))
                    .and_then(|v| v.as_str())
                    .unwrap_or("none");
                return Err(anyhow!(
                    "Gemini returned empty OCR text (blockReason: {}). Response snippet: {}",
                    block,
                    truncate_json(&res, 500)
                ));
            }
            (text, tokens)
        } else {
            let body = serde_json::json!({
                "model": model,
                "messages": [
                    {
                        "role": "user",
                        "content": [
                            { "type": "text", "text": prompt },
                            { "type": "image_url", "image_url": { "url": data_url } }
                        ]
                    }
                ]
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
            let tokens = res
                .get("usage")
                .and_then(|u| u.get("total_tokens"))
                .and_then(|v| v.as_i64())
                .unwrap_or(0);
            let text = extract_openai_text(&res);
            if text.trim().is_empty() {
                return Err(anyhow!(
                    "OpenAI returned empty OCR text. Response snippet: {}",
                    truncate_json(&res, 500)
                ));
            }
            (text, tokens)
        };

        Ok(serde_json::json!({
            "text": text,
            "tokens": tokens,
            "provider": provider_trimmed,
            "model": model,
            "mimeType": mime_type,
            "inputKind": input_kind
        }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}
