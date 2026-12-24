use crate::api::Result;
use theseus::logs::LogType;
use theseus::logs::{
    self, CensoredString, HistoricalLogCursor, HistoricalLogPage, LatestLogCursor, Logs,
};

/*
A log is a struct containing the filename string, stdout, and stderr, as follows:

pub struct Logs {
    pub filename:  String,
    pub stdout: String,
    pub stderr: String,
}
*/

pub fn init<R: tauri::Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("logs")
    .setup(|_app, _api| {
        tracing::info!("[boot] plugin logs setup enter");
        Ok(())
    })
        .js_init_script(include_str!("webview-logs.js"))
        .invoke_handler(tauri::generate_handler![
            logs_get_logs,
            logs_get_logs_by_filename,
            logs_get_output_by_filename,
            logs_get_output_tail_by_filename,
            logs_get_historical_page,
            logs_delete_logs,
            logs_delete_logs_by_filename,
            logs_get_latest_log_cursor,
            logs_get_live_log_buffer,
            logs_get_live_log_buffer_for_process,
            logs_clear_live_log_buffer,
            logs_clear_live_log_buffer_for_process,
            logs_log_webview,
        ])
        .build()
}

#[tauri::command]
pub fn logs_log_webview<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    level: &str,
    message: &str,
) {
    let label = webview.label();
    match level {
        "trace" => {
            tracing::trace!(target: "webview", webview = label, "{message}")
        }
        "debug" => {
            tracing::debug!(target: "webview", webview = label, "{message}")
        }
        "warn" => {
            tracing::warn!(target: "webview", webview = label, "{message}")
        }
        "error" => {
            tracing::error!(target: "webview", webview = label, "{message}")
        }
        _ => tracing::info!(target: "webview", webview = label, "{message}"),
    }
}

/// Get all logs for an instance, sorted by filename.
#[tauri::command]
pub async fn logs_get_logs(
    instance_id: &str,
    clear_contents: Option<bool>,
) -> Result<Vec<Logs>> {
    let val = logs::get_logs(instance_id, clear_contents).await?;

    Ok(val)
}

/// Get a log struct for an instance by filename.
#[tauri::command]
pub async fn logs_get_logs_by_filename(
    instance_id: &str,
    log_type: LogType,
    filename: String,
) -> Result<Logs> {
    Ok(logs::get_logs_by_filename(instance_id, log_type, filename).await?)
}

/// Get the output for an instance by filename.
#[tauri::command]
pub async fn logs_get_output_by_filename(
    instance_id: &str,
    log_type: LogType,
    filename: String,
) -> Result<CensoredString> {
    Ok(logs::get_output_by_filename(instance_id, log_type, &filename).await?)
}

/// Get the tail of an instance log by filename (bounded read: the agent only
/// needs the end of a giant log, not every megabyte of it).
#[tauri::command]
pub async fn logs_get_output_tail_by_filename(
    instance_id: &str,
    log_type: LogType,
    filename: String,
    max_bytes: Option<u64>,
) -> Result<CensoredString> {
    Ok(logs::get_output_tail_by_filename(instance_id, log_type, &filename, max_bytes).await?)
}

/// Read one bounded page from an archived log file.
#[tauri::command]
pub async fn logs_get_historical_page(
    instance_id: &str,
    log_type: LogType,
    filename: String,
    cursor: Option<HistoricalLogCursor>,
) -> Result<HistoricalLogPage> {
    Ok(logs::get_historical_log_page(instance_id, log_type, &filename, cursor).await?)
}

/// Delete all logs for an instance.
#[tauri::command]
pub async fn logs_delete_logs(instance_id: &str) -> Result<()> {
    Ok(logs::delete_logs(instance_id).await?)
}

/// Delete a log for an instance by filename.
#[tauri::command]
pub async fn logs_delete_logs_by_filename(
    instance_id: &str,
    log_type: LogType,
    filename: String,
) -> Result<()> {
    Ok(logs::delete_logs_by_filename(instance_id, log_type, &filename).await?)
}

/// Get live log from a cursor
#[tauri::command]
pub async fn logs_get_latest_log_cursor(
    instance_id: &str,
    cursor: u64, // 0 to start at beginning of file
) -> Result<LatestLogCursor> {
    Ok(logs::get_latest_log_cursor(instance_id, cursor).await?)
}

/// Get all buffered live log lines for an instance.
#[tauri::command]
pub async fn logs_get_live_log_buffer(
    instance_id: &str,
) -> Result<CensoredString> {
    Ok(logs::get_live_log_buffer(instance_id).await?)
}

/// Get the live log buffer of one copy of an instance.
#[tauri::command]
pub async fn logs_get_live_log_buffer_for_process(
    process_uuid: &str,
) -> Result<CensoredString> {
    Ok(logs::get_live_log_buffer_for_process(process_uuid).await?)
}

/// Clear the live log buffer for an instance.
#[tauri::command]
pub async fn logs_clear_live_log_buffer(instance_id: &str) -> Result<()> {
    logs::clear_live_log_buffer(instance_id);
    Ok(())
}

/// Clear the live log buffer of one copy of an instance.
#[tauri::command]
pub async fn logs_clear_live_log_buffer_for_process(
    process_uuid: &str,
) -> Result<()> {
    logs::clear_live_log_buffer_for_process(process_uuid);
    Ok(())
}
