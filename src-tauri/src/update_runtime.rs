use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    cmp::Ordering,
    collections::HashMap,
    fmt::Write as _,
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, SystemTime, UNIX_EPOCH},
};

const DEFAULT_MANIFEST_URL: &str = "https://term.xiaolin.help/updates/latest.json";
const PLATFORM_KEY: &str = "windows-x86_64";
const EVENT_NAME: &str = "update-status";
const CREATE_NO_WINDOW: u32 = 0x08000000;

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateRelease {
    pub version: String,
    #[serde(default)]
    pub published_at: Option<String>,
    #[serde(default)]
    pub mandatory: bool,
    #[serde(default)]
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePlatformAsset {
    pub url: String,
    #[serde(default)]
    pub file_name: Option<String>,
    #[serde(default)]
    pub size: u64,
    pub sha256: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct UpdateManifest {
    version: String,
    #[serde(default)]
    mandatory: bool,
    #[serde(default)]
    min_supported_version: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    notes: Vec<String>,
    #[serde(default)]
    platforms: HashMap<String, UpdatePlatformAsset>,
}

#[derive(Debug, Clone, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct ChangelogFile {
    #[serde(default)]
    releases: Vec<UpdateRelease>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    /// 当前运行版本（Rust Cargo 包版本，与 package.json / tauri.conf.json 同步）
    pub current_version: String,
    /// 当前形态是否支持自动更新（仅 Windows NSIS 安装版启用）
    pub supported: bool,
    pub latest_version: Option<String>,
    pub available: bool,
    pub mandatory: bool,
    pub min_supported_version: Option<String>,
    pub published_at: Option<String>,
    pub notes: Vec<String>,
    pub file_name: Option<String>,
    pub download_url: Option<String>,
    pub size: Option<u64>,
    pub sha256: Option<String>,
    /// idle / checking / up-to-date / available / downloading / verifying / installing / error
    pub phase: String,
    /// 下载/安装进度（0~100）
    pub progress: u8,
    pub message: String,
    pub error: Option<String>,
    pub checked_at: Option<u64>,
    /// 官网更新日志（新版本在前）
    pub changelog: Vec<UpdateRelease>,
}

impl UpdateStatus {
    fn initial() -> Self {
        let supported = is_update_supported();
        Self {
            current_version: env!("CARGO_PKG_VERSION").to_string(),
            supported,
            latest_version: None,
            available: false,
            mandatory: false,
            min_supported_version: None,
            published_at: None,
            notes: Vec::new(),
            file_name: None,
            download_url: None,
            size: None,
            sha256: None,
            phase: if supported { "idle" } else { "unsupported" }.to_string(),
            progress: 0,
            message: if supported {
                "等待检查更新".to_string()
            } else {
                "当前运行形态不启用自动更新".to_string()
            },
            error: None,
            checked_at: None,
            changelog: Vec::new(),
        }
    }
}

fn update_state() -> &'static Mutex<UpdateStatus> {
    static STATE: OnceLock<Mutex<UpdateStatus>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(UpdateStatus::initial()))
}

fn now_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

/// 仅 Windows 正式 NSIS 安装版启用自动更新；开发构建与便携版（superShell.exe）跳过
fn is_update_supported() -> bool {
    if cfg!(debug_assertions) {
        return false;
    }
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    exe.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.eq_ignore_ascii_case("super-shell-client.exe"))
        .unwrap_or(false)
}

fn manifest_url() -> String {
    std::env::var("SUPER_SHELL_UPDATE_MANIFEST_URL")
        .ok()
        .filter(|value| !value.trim().is_empty())
        .unwrap_or_else(|| DEFAULT_MANIFEST_URL.to_string())
}

fn changelog_url(manifest_url: &str) -> String {
    if let Ok(url) = std::env::var("SUPER_SHELL_UPDATE_CHANGELOG_URL") {
        if !url.trim().is_empty() {
            return url;
        }
    }
    let trimmed = manifest_url.split('?').next().unwrap_or(manifest_url);
    let base = trimmed.rsplit_once('/').map(|(dir, _)| dir).unwrap_or(trimmed);
    format!("{base}/changelog.json")
}

fn cache_busted_url(url: &str, stamp: u64) -> String {
    let separator = if url.contains('?') { '&' } else { '?' };
    format!("{url}{separator}_ts={stamp}")
}

fn resolve_asset_url(manifest_url: &str, raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.starts_with("http://") || trimmed.starts_with("https://") {
        return trimmed.to_string();
    }
    let base = manifest_url.split('?').next().unwrap_or(manifest_url);
    if trimmed.starts_with('/') {
        if let Some(scheme_end) = base.find("://") {
            let host_start = scheme_end + 3;
            let authority_end = base[host_start..]
                .find('/')
                .map(|offset| host_start + offset)
                .unwrap_or(base.len());
            return format!("{}{}", &base[..authority_end], trimmed);
        }
    }
    let dir = base.rsplit_once('/').map(|(parent, _)| parent).unwrap_or(base);
    format!("{dir}/{}", trimmed.trim_start_matches("./"))
}

fn curl_binary() -> &'static str {
    if cfg!(windows) {
        "curl.exe"
    } else {
        "curl"
    }
}

fn hide_console(command: &mut Command) {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(CREATE_NO_WINDOW);
    }
}

fn fetch_text(url: &str, timeout_seconds: u32) -> Result<String, String> {
    let mut command = Command::new(curl_binary());
    command
        .arg("--silent")
        .arg("--show-error")
        .arg("--fail")
        .arg("--location")
        .arg("--connect-timeout")
        .arg("8")
        .arg("--max-time")
        .arg(timeout_seconds.to_string())
        .arg("--header")
        .arg("Cache-Control: no-cache")
        .arg("--header")
        .arg("Pragma: no-cache")
        .arg(&cache_busted_url(url, now_millis()));
    hide_console(&mut command);
    let output = command
        .output()
        .map_err(|error| format!("无法发起更新检查请求：{error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "更新服务暂不可达".to_string()
        } else {
            format!("更新服务暂不可达：{stderr}")
        });
    }
    String::from_utf8(output.stdout).map_err(|_| "更新清单格式异常".to_string())
}

fn parse_manifest(raw: &str) -> Result<UpdateManifest, String> {
    let manifest: UpdateManifest =
        serde_json::from_str(raw).map_err(|error| format!("更新清单解析失败：{error}"))?;
    if manifest.version.trim().is_empty() {
        return Err("更新清单缺少版本号".to_string());
    }
    Ok(manifest)
}

fn platform_asset(manifest: &UpdateManifest, manifest_url: &str) -> Result<UpdatePlatformAsset, String> {
    let asset = manifest
        .platforms
        .get(PLATFORM_KEY)
        .or_else(|| manifest.platforms.values().next())
        .ok_or_else(|| "更新清单缺少当前平台安装包信息".to_string())?;
    let sha256 = asset.sha256.trim().to_lowercase();
    if sha256.len() != 64 || !sha256.chars().all(|ch| ch.is_ascii_hexdigit()) {
        return Err("更新清单的安装包校验值无效".to_string());
    }
    if asset.size == 0 {
        return Err("更新清单的安装包大小无效".to_string());
    }
    let url = resolve_asset_url(manifest_url, &asset.url);
    if !url.starts_with("https://") && !url.starts_with("http://") {
        return Err("更新清单的安装包地址无效".to_string());
    }
    let file_name = asset
        .file_name
        .clone()
        .filter(|name| !name.trim().is_empty())
        .unwrap_or_else(|| {
            url.rsplit('/')
                .next()
                .unwrap_or("superShell-update-setup.exe")
                .to_string()
        });
    Ok(UpdatePlatformAsset {
        url,
        file_name: Some(file_name),
        size: asset.size,
        sha256,
    })
}

fn parse_version(value: &str) -> Vec<u64> {
    let trimmed = value.trim().trim_start_matches(['v', 'V']);
    let core = trimmed
        .split(['-', '+'])
        .next()
        .unwrap_or(trimmed);
    core.split('.')
        .map(|part| {
            part.chars()
                .take_while(|ch| ch.is_ascii_digit())
                .collect::<String>()
                .parse::<u64>()
                .unwrap_or(0)
        })
        .collect()
}

fn compare_versions(left: &str, right: &str) -> Ordering {
    let left_parts = parse_version(left);
    let right_parts = parse_version(right);
    let length = left_parts.len().max(right_parts.len());
    for index in 0..length {
        let a = left_parts.get(index).copied().unwrap_or(0);
        let b = right_parts.get(index).copied().unwrap_or(0);
        match a.cmp(&b) {
            Ordering::Equal => continue,
            ordering => return ordering,
        }
    }
    Ordering::Equal
}

fn is_mandatory_update(
    available: bool,
    manifest_mandatory: bool,
    current_version: &str,
    min_supported_version: Option<&str>,
) -> bool {
    if !available {
        return false;
    }
    if manifest_mandatory {
        return true;
    }
    min_supported_version
        .map(|min| compare_versions(current_version, min) == Ordering::Less)
        .unwrap_or(false)
}

fn sha256_file(path: &Path) -> Result<String, String> {
    let mut file = fs::File::open(path).map_err(|error| format!("无法读取安装包：{error}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 1024 * 128];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|error| format!("读取安装包失败：{error}"))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest = hasher.finalize();
    let mut hex = String::with_capacity(64);
    for byte in digest {
        let _ = write!(&mut hex, "{byte:02x}");
    }
    Ok(hex)
}

fn sanitize_file_name(name: &str, version: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|value| value.to_str())
        .unwrap_or("");
    let safe = base
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || matches!(ch, '.' | '_' | '-'));
    if safe && base.to_lowercase().ends_with(".exe") {
        base.to_string()
    } else {
        format!("superShell-{version}-x64-setup.exe")
    }
}

fn update_state_snapshot() -> UpdateStatus {
    update_state()
        .lock()
        .map(|state| state.clone())
        .unwrap_or_else(|_| UpdateStatus::initial())
}

fn mutate_and_emit<F>(app: &tauri::AppHandle, mutate: F)
where
    F: FnOnce(&mut UpdateStatus),
{
    let snapshot = match update_state().lock() {
        Ok(mut state) => {
            mutate(&mut state);
            state.clone()
        }
        Err(_) => return,
    };
    use tauri::Emitter;
    let _ = app.emit(EVENT_NAME, &snapshot);
}

fn check_for_update_sync() -> Result<UpdateStatus, String> {
    if !is_update_supported() {
        return Ok(update_state_snapshot());
    }
    {
        let mut state = update_state()
            .lock()
            .map_err(|_| "更新状态锁异常".to_string())?;
        state.phase = "checking".to_string();
        state.message = "正在检查更新…".to_string();
        state.error = None;
    }

    let manifest_url = manifest_url();
    let manifest = fetch_text(&manifest_url, 20).and_then(|raw| parse_manifest(&raw));
    let manifest = match manifest {
        Ok(manifest) => manifest,
        Err(error) => {
            let mut state = update_state()
                .lock()
                .map_err(|_| "更新状态锁异常".to_string())?;
            state.phase = if state.available { "available" } else { "error" }.to_string();
            state.error = Some(error.clone());
            state.checked_at = Some(now_millis());
            return Err(error);
        }
    };

    let asset = match platform_asset(&manifest, &manifest_url) {
        Ok(asset) => asset,
        Err(error) => {
            let mut state = update_state()
                .lock()
                .map_err(|_| "更新状态锁异常".to_string())?;
            state.phase = if state.available { "available" } else { "error" }.to_string();
            state.error = Some(error.clone());
            state.checked_at = Some(now_millis());
            return Err(error);
        }
    };

    /* 更新日志作为独立文件提供；拉取失败不阻塞版本检查，沿用上次缓存 */
    let changelog = fetch_text(&changelog_url(&manifest_url), 15)
        .ok()
        .and_then(|raw| serde_json::from_str::<ChangelogFile>(&raw).ok())
        .map(|file| file.releases)
        .filter(|releases| !releases.is_empty());

    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let available = compare_versions(&manifest.version, &current_version) == Ordering::Greater;
    let mandatory = is_mandatory_update(
        available,
        manifest.mandatory,
        &current_version,
        manifest.min_supported_version.as_deref(),
    );

    let mut state = update_state()
        .lock()
        .map_err(|_| "更新状态锁异常".to_string())?;
    state.latest_version = Some(manifest.version.clone());
    state.available = available;
    state.mandatory = mandatory;
    state.min_supported_version = manifest.min_supported_version.clone();
    state.published_at = manifest.published_at.clone();
    state.notes = manifest.notes.clone();
    state.file_name = asset.file_name.clone();
    state.download_url = Some(asset.url.clone());
    state.size = Some(asset.size);
    state.sha256 = Some(asset.sha256.clone());
    state.progress = 0;
    state.error = None;
    state.checked_at = Some(now_millis());
    if available {
        state.phase = "available".to_string();
        state.message = if mandatory {
            format!("发现新版本 {}，当前版本过低，需立即更新", manifest.version)
        } else {
            format!("发现新版本 {}", manifest.version)
        };
    } else {
        state.phase = "up-to-date".to_string();
        state.message = "当前已是最新版本".to_string();
    }

    if let Some(releases) = changelog {
        state.changelog = releases;
    } else if state.changelog.is_empty() {
        state.changelog = vec![UpdateRelease {
            version: manifest.version.clone(),
            published_at: manifest.published_at.clone(),
            mandatory: manifest.mandatory,
            notes: manifest.notes.clone(),
        }];
    }
    Ok(state.clone())
}

#[tauri::command]
pub async fn check_for_update() -> Result<UpdateStatus, String> {
    tauri::async_runtime::spawn_blocking(check_for_update_sync)
        .await
        .map_err(|error| format!("更新检查任务失败：{error}"))?
}

#[tauri::command]
pub fn get_update_state() -> UpdateStatus {
    update_state_snapshot()
}

#[tauri::command]
pub fn get_app_version() -> String {
    env!("CARGO_PKG_VERSION").to_string()
}

fn set_update_error(app: &tauri::AppHandle, message: String) {
    mutate_and_emit(app, |state| {
        state.phase = "error".to_string();
        state.error = Some(message.clone());
        state.message = message;
    });
}

fn escape_ps_single_quotes(value: &str) -> String {
    value.replace('\'', "''")
}

fn spawn_install_helper(
    installer_path: &Path,
    current_exe: &Path,
    parent_pid: u32,
) -> Result<(), String> {
    let temp_dir = std::env::temp_dir().join("superShell-updates");
    fs::create_dir_all(&temp_dir).map_err(|error| format!("无法创建更新目录：{error}"))?;
    let script_path = temp_dir.join("install-update.ps1");
    let log_path = temp_dir.join("update-helper.log");
    let installer = escape_ps_single_quotes(&installer_path.to_string_lossy());
    let target = escape_ps_single_quotes(&current_exe.to_string_lossy());
    let log = escape_ps_single_quotes(&log_path.to_string_lossy());
    let script = format!(
        "$ErrorActionPreference = 'Continue'\r\n\
$log = '{log}'\r\n\
$target = '{target}'\r\n\
function Write-UpdateLog($message) {{ Add-Content -Path $log -Value (\"[\" + (Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + \"] \" + $message) -Encoding UTF8 }}\r\n\
Write-UpdateLog ('helper started, waiting for pid {parent_pid}')\r\n\
try {{ Wait-Process -Id {parent_pid} -Timeout 45 -ErrorAction SilentlyContinue }} catch {{}}\r\n\
Start-Sleep -Milliseconds 800\r\n\
Write-UpdateLog 'running installer silently'\r\n\
try {{\r\n\
  $setup = Start-Process -FilePath '{installer}' -ArgumentList '/S' -PassThru -Wait -WindowStyle Hidden\r\n\
  Write-UpdateLog ('installer exit code: ' + $setup.ExitCode)\r\n\
}} catch {{\r\n\
  Write-UpdateLog ('installer failed: ' + $_.Exception.Message)\r\n\
}}\r\n\
if (Test-Path $target) {{\r\n\
  Write-UpdateLog 'starting target executable'\r\n\
  try {{ Start-Process -FilePath $target }} catch {{ Write-UpdateLog ('start failed: ' + $_.Exception.Message) }}\r\n\
}} else {{\r\n\
  Write-UpdateLog 'target executable missing after install'\r\n\
}}\r\n"
    );
    fs::write(&script_path, script).map_err(|error| format!("无法写入更新脚本：{error}"))?;
    let mut command = Command::new("powershell.exe");
    command
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-WindowStyle")
        .arg("Hidden")
        .arg("-File")
        .arg(&script_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    hide_console(&mut command);
    command
        .spawn()
        .map_err(|error| format!("无法启动更新安装器：{error}"))?;
    Ok(())
}

fn install_update_inner(app: tauri::AppHandle) {
    let snapshot = match update_state().lock() {
        Ok(state) => state.clone(),
        Err(_) => return,
    };
    let Some(url) = snapshot.download_url.clone() else {
        set_update_error(&app, "更新清单缺少安装包地址".to_string());
        return;
    };
    let Some(expected_sha) = snapshot.sha256.clone() else {
        set_update_error(&app, "更新清单缺少校验值".to_string());
        return;
    };
    let Some(expected_size) = snapshot.size else {
        set_update_error(&app, "更新清单缺少安装包大小".to_string());
        return;
    };
    let version = snapshot.latest_version.clone().unwrap_or_else(|| "latest".to_string());
    let file_name = sanitize_file_name(
        snapshot.file_name.as_deref().unwrap_or(""),
        &version,
    );

    let temp_dir = std::env::temp_dir().join("superShell-updates");
    if let Err(error) = fs::create_dir_all(&temp_dir) {
        set_update_error(&app, format!("无法创建更新目录：{error}"));
        return;
    }
    let installer_path: PathBuf = temp_dir.join(&file_name);
    let part_path: PathBuf = temp_dir.join(format!("{file_name}.part"));
    let error_log: PathBuf = temp_dir.join("curl-error.log");
    let _ = fs::remove_file(&part_path);
    let _ = fs::remove_file(&installer_path);
    let _ = fs::remove_file(&error_log);

    mutate_and_emit(&app, |state| {
        state.phase = "downloading".to_string();
        state.progress = 0;
        state.error = None;
        state.message = "正在下载更新 0%".to_string();
    });

    let stderr_file = match fs::File::create(&error_log) {
        Ok(file) => file,
        Err(error) => {
            set_update_error(&app, format!("无法准备下载日志：{error}"));
            return;
        }
    };
    let mut command = Command::new(curl_binary());
    command
        .arg("--silent")
        .arg("--show-error")
        .arg("--fail")
        .arg("--location")
        .arg("--retry")
        .arg("1")
        .arg("--connect-timeout")
        .arg("15")
        .arg("--max-time")
        .arg("900")
        .arg("--output")
        .arg(&part_path)
        .arg(&url)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::from(stderr_file));
    hide_console(&mut command);
    let mut child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            set_update_error(&app, format!("无法开始下载更新：{error}"));
            return;
        }
    };

    let mut last_progress: u8 = 0;
    let download_ok = loop {
        match child.try_wait() {
            Ok(Some(status)) => break status.success(),
            Ok(None) => {
                if let Ok(metadata) = fs::metadata(&part_path) {
                    let percent = ((metadata.len().min(expected_size) * 100) / expected_size).min(95) as u8;
                    if percent != last_progress {
                        last_progress = percent;
                        mutate_and_emit(&app, |state| {
                            state.phase = "downloading".to_string();
                            state.progress = percent;
                            state.message = format!("正在下载更新 {percent}%");
                        });
                    }
                }
                thread::sleep(Duration::from_millis(180));
            }
            Err(error) => {
                let _ = child.kill();
                let _ = child.wait();
                let _ = fs::remove_file(&part_path);
                set_update_error(&app, format!("下载更新失败：{error}"));
                return;
            }
        }
    };

    if !download_ok {
        let detail = fs::read_to_string(&error_log).unwrap_or_default();
        let _ = fs::remove_file(&part_path);
        let detail = detail.trim();
        set_update_error(
            &app,
            if detail.is_empty() {
                "下载更新失败，请检查网络后重试".to_string()
            } else {
                format!("下载更新失败：{detail}")
            },
        );
        return;
    }

    let downloaded_size = fs::metadata(&part_path).map(|meta| meta.len()).unwrap_or(0);
    if downloaded_size != expected_size {
        let _ = fs::remove_file(&part_path);
        set_update_error(
            &app,
            format!("安装包大小不一致（期望 {expected_size}，实际 {downloaded_size}）"),
        );
        return;
    }

    mutate_and_emit(&app, |state| {
        state.phase = "verifying".to_string();
        state.progress = 96;
        state.message = "正在校验安装包…".to_string();
    });
    let actual_sha = match sha256_file(&part_path) {
        Ok(value) => value,
        Err(error) => {
            let _ = fs::remove_file(&part_path);
            set_update_error(&app, error);
            return;
        }
    };
    if !actual_sha.eq_ignore_ascii_case(&expected_sha) {
        let _ = fs::remove_file(&part_path);
        set_update_error(&app, "安装包校验失败，请重试".to_string());
        return;
    }
    if let Err(error) = fs::rename(&part_path, &installer_path) {
        let _ = fs::remove_file(&part_path);
        set_update_error(&app, format!("准备安装包失败：{error}"));
        return;
    }

    mutate_and_emit(&app, |state| {
        state.phase = "installing".to_string();
        state.progress = 100;
        state.message = "正在安装更新，即将重启…".to_string();
    });

    let exe_path = std::env::current_exe().unwrap_or_default();
    let exe_path = normalize_windows_path(exe_path);
    let pid = std::process::id();
    if let Err(error) = spawn_install_helper(&installer_path, &exe_path, pid) {
        set_update_error(&app, error);
        return;
    }

    /* 安装器会检查应用是否仍在运行：先停掉内置 Java 后端，再退出当前进程，由辅助脚本完成安装并重启 */
    crate::backend_runtime::stop_backend_runtime_internal();
    thread::sleep(Duration::from_millis(350));
    app.exit(0);
}

/// Windows `current_exe` 返回 `\\?\C:\...` 扩展路径，传给 PowerShell/安装器前剥掉前缀
fn normalize_windows_path(path: PathBuf) -> PathBuf {
    #[cfg(windows)]
    {
        let text = path.to_string_lossy();
        if let Some(rest) = text.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{rest}"));
        }
        if let Some(rest) = text.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path
}

#[tauri::command]
pub fn start_update_install(app: tauri::AppHandle) -> Result<UpdateStatus, String> {
    let mut state = update_state()
        .lock()
        .map_err(|_| "更新状态锁异常".to_string())?;
    if !state.supported {
        return Err("当前运行形态不启用自动更新".to_string());
    }
    if matches!(
        state.phase.as_str(),
        "downloading" | "verifying" | "installing"
    ) {
        return Err("更新正在进行中，请稍候".to_string());
    }
    if !state.available
        || state.download_url.is_none()
        || state.sha256.is_none()
        || state.size.is_none()
    {
        return Err("当前没有可用更新".to_string());
    }
    state.phase = "downloading".to_string();
    state.progress = 0;
    state.error = None;
    state.message = "正在下载更新 0%".to_string();
    let snapshot = state.clone();
    drop(state);
    thread::spawn(move || install_update_inner(app));
    Ok(snapshot)
}

/// 强制更新弹窗「不用了」：立即停止内置后端并退出应用
#[tauri::command]
pub fn quit_app(app: tauri::AppHandle) {
    crate::backend_runtime::stop_backend_runtime_internal();
    app.exit(0);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compare_versions_handles_semver_segments() {
        assert_eq!(compare_versions("0.2.0", "0.1.0"), Ordering::Greater);
        assert_eq!(compare_versions("0.10.0", "0.9.9"), Ordering::Greater);
        assert_eq!(compare_versions("1.0", "1.0.0"), Ordering::Equal);
        assert_eq!(compare_versions("v0.1.0", "0.1.0"), Ordering::Equal);
        assert_eq!(compare_versions("0.1.0", "0.1.1"), Ordering::Less);
    }

    #[test]
    fn mandatory_update_respects_flag_and_min_supported_version() {
        assert!(!is_mandatory_update(false, true, "0.1.0", Some("0.2.0")));
        assert!(is_mandatory_update(true, true, "0.1.0", None));
        assert!(is_mandatory_update(true, false, "0.1.0", Some("0.2.0")));
        assert!(!is_mandatory_update(true, false, "0.2.0", Some("0.1.0")));
    }

    #[test]
    fn parses_manifest_and_resolves_relative_asset_url() {
        let manifest_url = "https://term.xiaolin.help/updates/latest.json";
        let raw = r#"{
          "version": "0.2.0",
          "mandatory": false,
          "minSupportedVersion": "0.1.0",
          "notes": ["修复自动更新"],
          "platforms": {
            "windows-x86_64": {
              "url": "/updates/superShell_0.2.0_x64-setup.exe",
              "fileName": "superShell_0.2.0_x64-setup.exe",
              "size": 123,
              "sha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
            }
          }
        }"#;
        let manifest = parse_manifest(raw).expect("manifest should parse");
        assert_eq!(manifest.version, "0.2.0");
        let asset = platform_asset(&manifest, manifest_url).expect("asset should parse");
        assert_eq!(
            asset.url,
            "https://term.xiaolin.help/updates/superShell_0.2.0_x64-setup.exe"
        );
        assert_eq!(asset.size, 123);
    }

    #[test]
    fn rejects_invalid_asset_sha_and_sanitizes_file_name() {
        let manifest = UpdateManifest {
            version: "0.2.0".to_string(),
            mandatory: false,
            min_supported_version: None,
            published_at: None,
            notes: vec![],
            platforms: HashMap::from([(
                PLATFORM_KEY.to_string(),
                UpdatePlatformAsset {
                    url: "https://term.xiaolin.help/updates/setup.exe".to_string(),
                    file_name: None,
                    size: 10,
                    sha256: "bad".to_string(),
                },
            )]),
        };
        assert!(platform_asset(&manifest, "https://term.xiaolin.help/updates/latest.json").is_err());
        assert_eq!(
            sanitize_file_name("../../evil.exe", "0.2.0"),
            "evil.exe"
        );
        assert_eq!(
            sanitize_file_name("../evil.ps1", "0.2.0"),
            "superShell-0.2.0-x64-setup.exe"
        );
    }

    #[test]
    fn sha256_file_matches_known_digest() {
        let path = std::env::temp_dir().join(format!("super-shell-sha-test-{}.bin", std::process::id()));
        fs::write(&path, b"abc").unwrap();
        let digest = sha256_file(&path).unwrap();
        let _ = fs::remove_file(&path);
        assert_eq!(
            digest,
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
        );
    }

    #[test]
    fn cache_busted_url_preserves_existing_query() {
        assert_eq!(
            cache_busted_url("https://a/latest.json", 123),
            "https://a/latest.json?_ts=123"
        );
        assert_eq!(
            cache_busted_url("https://a/latest.json?v=1", 123),
            "https://a/latest.json?v=1&_ts=123"
        );
        assert_eq!(
            changelog_url("https://term.xiaolin.help/updates/latest.json"),
            "https://term.xiaolin.help/updates/changelog.json"
        );
    }
}
