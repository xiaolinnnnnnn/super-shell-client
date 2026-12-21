mod backend_runtime;
mod update_runtime;

use std::fs;
use std::path::PathBuf;
use tauri::Manager;

/// 双级缓存的二级目录：与当前运行中的 exe 同级 data 文件夹
fn cache_data_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|error| format!("无法定位程序路径: {error}"))?;
    let parent = exe
        .parent()
        .ok_or_else(|| "无法定位程序所在目录".to_string())?;
    Ok(parent.join("data"))
}

fn is_valid_cache_key(key: &str) -> bool {
    !key.is_empty()
        && key.len() <= 96
        && key
            .chars()
            .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-'))
}

fn cache_file_path(key: &str) -> Result<PathBuf, String> {
    if !is_valid_cache_key(key) {
        return Err("非法的缓存键".to_string());
    }
    Ok(cache_data_dir()?.join(format!("{key}.json")))
}

#[tauri::command]
fn cache_list() -> Result<Vec<String>, String> {
    let dir = cache_data_dir()?;
    if !dir.exists() {
        return Ok(Vec::new());
    }
    let entries = fs::read_dir(&dir).map_err(|error| format!("无法读取数据目录: {error}"))?;
    let mut keys = Vec::new();
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        if let Some(name) = path.file_name().and_then(|value| value.to_str()) {
            if let Some(key) = name.strip_suffix(".json") {
                if is_valid_cache_key(key) {
                    keys.push(key.to_string());
                }
            }
        }
    }
    keys.sort();
    Ok(keys)
}

#[tauri::command]
fn cache_read(key: String) -> Result<Option<String>, String> {
    let path = cache_file_path(&key)?;
    match fs::read_to_string(&path) {
        Ok(text) => Ok(Some(text)),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(error) => Err(format!("读取本地数据失败: {error}")),
    }
}

#[tauri::command]
fn cache_write(key: String, value: String) -> Result<(), String> {
    let dir = cache_data_dir()?;
    fs::create_dir_all(&dir).map_err(|error| format!("无法创建数据目录: {error}"))?;
    let path = cache_file_path(&key)?;
    let temp_path = dir.join(format!(".{key}.tmp"));
    fs::write(&temp_path, value.as_bytes())
        .map_err(|error| format!("写入本地数据失败: {error}"))?;
    if fs::rename(&temp_path, &path).is_err() {
        let _ = fs::remove_file(&temp_path);
        fs::write(&path, value.as_bytes())
            .map_err(|error| format!("写入本地数据失败: {error}"))?;
    }
    Ok(())
}

#[tauri::command]
fn cache_remove(key: String) -> Result<(), String> {
    let path = cache_file_path(&key)?;
    match fs::remove_file(&path) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(format!("删除本地数据失败: {error}")),
    }
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            /* 首次启动即创建 exe 同级 data 文件夹，不等第一次写入 */
            if let Ok(dir) = cache_data_dir() {
                let _ = fs::create_dir_all(dir);
            }
            /* 拉起内置 Java 后端：启动阶段由前端启动页消费，不阻塞窗口创建 */
            let handle = app.handle().clone();
            if let Err(error) = backend_runtime::ensure_backend_started(handle) {
                eprintln!("[backend-runtime] 启动失败：{error}");
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            greet,
            cache_list,
            cache_read,
            cache_write,
            cache_remove,
            backend_runtime::start_backend_runtime,
            backend_runtime::get_backend_runtime_status,
            backend_runtime::stop_backend_runtime,
            update_runtime::get_app_version,
            update_runtime::get_update_state,
            update_runtime::check_for_update,
            update_runtime::start_update_install,
            update_runtime::quit_app
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(|_app_handle, event| match event {
            tauri::RunEvent::ExitRequested { .. } | tauri::RunEvent::Exit => {
                backend_runtime::stop_backend_runtime_internal();
            }
            _ => {}
        });
}
