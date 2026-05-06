use anyhow::{anyhow, Result};
use chrono::Utc;
use csv::WriterBuilder;
use serde::Serialize;
use serde_json::Value;
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};

#[derive(Serialize)]
struct TransactionRow {
    transaction_id: String,
    document_type: String,
    receipt_date: String,
    merchant_name: String,
    category: String,
    currency: String,
    total_amount: f64,
    vat_amount: f64,
    vat_rate: String,
    gross_amount: f64,
    payment_method: String,
    merchant_address: String,
    confidence: f64,
    raw_text_snippet: String,
    notes: String,
    created_at_utc: String,
}

#[derive(Serialize)]
struct ItemRow {
    transaction_id: String,
    document_type: String,
    receipt_date: String,
    merchant_name: String,
    category: String,
    item_name: String,
    quantity: f64,
    unit_price: f64,
    subtotal: f64,
    currency: String,
    created_at_utc: String,
}

fn default_base_dir() -> PathBuf {
    #[cfg(target_os = "macos")]
    {
        if let Some(doc) = dirs::document_dir() {
            return doc.join("AgentCanvas").join("bookkeeping");
        }
        if let Some(home) = dirs::home_dir() {
            return home
                .join("Documents")
                .join("AgentCanvas")
                .join("bookkeeping");
        }
        if let Some(data) = dirs::data_local_dir() {
            return data.join("AgentCanvas").join("bookkeeping");
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(doc) = dirs::document_dir() {
            return doc.join("AgentCanvas").join("bookkeeping");
        }
        if let Some(data) = dirs::data_local_dir() {
            return data.join("AgentCanvas").join("bookkeeping");
        }
    }

    #[cfg(all(not(target_os = "windows"), not(target_os = "macos")))]
    {
        if let Some(doc) = dirs::document_dir() {
            return doc.join("AgentCanvas").join("bookkeeping");
        }
        if let Some(data) = dirs::data_local_dir() {
            return data.join("AgentCanvas").join("bookkeeping");
        }
    }

    std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("bookkeeping")
}

fn resolve_base_dir(base_dir: Option<String>) -> PathBuf {
    match base_dir {
        Some(dir) if !dir.trim().is_empty() => {
            let raw = dir.trim();
            if raw == "~" {
                if let Some(home) = dirs::home_dir() {
                    return home;
                }
            }
            if let Some(rest) = raw.strip_prefix("~/") {
                if let Some(home) = dirs::home_dir() {
                    return home.join(rest);
                }
            }
            PathBuf::from(raw)
        }
        _ => default_base_dir(),
    }
}

fn sanitize_filename(input: &str, fallback: &str) -> String {
    let mut out = String::new();
    for ch in input.chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch.to_ascii_lowercase());
        } else if ch.is_whitespace() || ch == '/' || ch == '\\' {
            out.push('_');
        }
    }
    let trimmed = out.trim_matches('_');
    if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    }
}

fn as_string(v: Option<&Value>) -> String {
    match v {
        Some(Value::String(s)) => s.trim().to_string(),
        Some(Value::Null) | None => String::new(),
        Some(other) => other.to_string(),
    }
}

fn as_f64(v: Option<&Value>, default: f64) -> f64 {
    match v {
        Some(Value::Number(n)) => n.as_f64().unwrap_or(default),
        Some(Value::String(s)) => s.trim().parse::<f64>().unwrap_or(default),
        _ => default,
    }
}

fn append_csv_row<T: Serialize>(path: &Path, row: &T) -> Result<()> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)?;
    }

    let has_content = fs::metadata(path).map(|m| m.len() > 0).unwrap_or(false);
    let file = OpenOptions::new().create(true).append(true).open(path)?;
    let mut writer = WriterBuilder::new()
        .has_headers(!has_content)
        .from_writer(file);
    writer.serialize(row)?;
    writer.flush()?;
    Ok(())
}

#[tauri::command]
pub async fn csv_append_rows(
    payload: Value,
    base_dir: Option<String>,
    document_type: Option<String>,
) -> Result<Value, String> {
    async move {
        let obj = payload
            .as_object()
            .ok_or_else(|| anyhow!("payload must be a JSON object"))?;

        let inferred_doc_type = as_string(obj.get("document_type"));
        let doc_type = document_type
            .unwrap_or_else(|| {
                if inferred_doc_type.is_empty() {
                    "receipt".to_string()
                } else {
                    inferred_doc_type
                }
            })
            .to_lowercase();

        let receipt_date = {
            let d = as_string(obj.get("receipt_date"));
            if d.is_empty() || d.eq_ignore_ascii_case("null") {
                "UNSPECIFIED".to_string()
            } else {
                d
            }
        };
        let merchant_name = {
            let m = as_string(obj.get("merchant_name"));
            if m.is_empty() {
                "UNKNOWN_MERCHANT".to_string()
            } else {
                m
            }
        };
        let category = {
            let c = as_string(obj.get("category"));
            if c.is_empty() {
                "other".to_string()
            } else {
                c
            }
        };
        let currency = {
            let c = as_string(obj.get("currency"));
            if c.is_empty() {
                "GBP".to_string()
            } else {
                c
            }
        };

        let total_amount = as_f64(obj.get("total_amount"), 0.0);
        let vat_amount = as_f64(obj.get("vat_amount"), 0.0);
        let gross_amount = total_amount + vat_amount;
        let vat_rate = {
            let raw = as_string(obj.get("vat_rate"));
            if raw.is_empty() || raw.eq_ignore_ascii_case("null") {
                String::new()
            } else {
                raw
            }
        };
        let payment_method = as_string(obj.get("payment_method"));
        let merchant_address = as_string(obj.get("merchant_address"));
        let confidence = as_f64(obj.get("confidence"), 0.0);
        let raw_text_snippet = as_string(obj.get("raw_text_snippet"));
        let notes = as_string(obj.get("notes"));

        let now = Utc::now();
        let now_str = now.to_rfc3339();
        let tx_id = format!(
            "{}-{}",
            now.format("%Y%m%d%H%M%S%3f"),
            sanitize_filename(&merchant_name, "merchant")
        );

        let root = resolve_base_dir(base_dir);
        let by_category_dir = root.join("by_category");
        let by_document_dir = root.join("by_document");

        fs::create_dir_all(&root)?;
        fs::create_dir_all(&by_category_dir)?;
        fs::create_dir_all(&by_document_dir)?;

        let tx_row = TransactionRow {
            transaction_id: tx_id.clone(),
            document_type: doc_type.clone(),
            receipt_date: receipt_date.clone(),
            merchant_name: merchant_name.clone(),
            category: category.clone(),
            currency: currency.clone(),
            total_amount,
            vat_amount,
            vat_rate,
            gross_amount,
            payment_method,
            merchant_address,
            confidence,
            raw_text_snippet,
            notes,
            created_at_utc: now_str.clone(),
        };

        let ledger_all = root.join("ledger_all.csv");
        let category_file = by_category_dir.join(format!(
            "{}.csv",
            sanitize_filename(&category, "other")
        ));
        let document_file = by_document_dir.join(format!(
            "{}.csv",
            sanitize_filename(&doc_type, "receipt")
        ));

        append_csv_row(&ledger_all, &tx_row)?;
        append_csv_row(&category_file, &tx_row)?;
        append_csv_row(&document_file, &tx_row)?;

        let mut item_rows_written = 0usize;
        let items_all = root.join("items_all.csv");

        if let Some(items) = obj.get("items").and_then(|v| v.as_array()) {
            for item in items {
                let item_obj = match item.as_object() {
                    Some(v) => v,
                    None => continue,
                };
                let row = ItemRow {
                    transaction_id: tx_id.clone(),
                    document_type: doc_type.clone(),
                    receipt_date: receipt_date.clone(),
                    merchant_name: merchant_name.clone(),
                    category: category.clone(),
                    item_name: {
                        let n = as_string(item_obj.get("name"));
                        if n.is_empty() {
                            "UNKNOWN_ITEM".to_string()
                        } else {
                            n
                        }
                    },
                    quantity: as_f64(item_obj.get("quantity"), 0.0),
                    unit_price: as_f64(item_obj.get("unit_price"), 0.0),
                    subtotal: as_f64(item_obj.get("subtotal"), 0.0),
                    currency: currency.clone(),
                    created_at_utc: now_str.clone(),
                };
                append_csv_row(&items_all, &row)?;
                item_rows_written += 1;
            }
        }

        Ok(serde_json::json!({
            "ok": true,
            "transactionId": tx_id,
            "baseDir": root.to_string_lossy(),
            "files": {
                "ledgerAll": ledger_all.to_string_lossy(),
                "category": category_file.to_string_lossy(),
                "document": document_file.to_string_lossy(),
                "itemsAll": items_all.to_string_lossy(),
            },
            "rowsWritten": {
                "transactions": 1,
                "items": item_rows_written,
            }
        }))
    }
    .await
    .map_err(|e: anyhow::Error| e.to_string())
}
