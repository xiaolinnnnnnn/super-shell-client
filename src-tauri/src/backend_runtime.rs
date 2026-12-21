use serde::Serialize;
use std::{
    fs::{self, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    net::{SocketAddr, TcpListener, TcpStream},
    path::{Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{Mutex, OnceLock},
    thread,
    time::{Duration, Instant},
};
use tauri::{AppHandle, Emitter, Manager};

const WEBSITE_BASE_URL: &str = "https://term.xiaolin.help";
const HEALTH_TIMEOUT: Duration = Duration::from_secs(90);
const LOG_MAX_BYTES: u64 = 10 * 1024 * 1024;
const EVENT_NAME: &str = "backend-runtime-status";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BackendRuntimeStatus {
    /// 子进程是否存活
    pub running: bool,
    /// 健康检查是否通过（前端只有在 ready=true 时才把 API 地址切到本机后端）
    pub ready: bool,
    pub port: u16,
    pub base_url: Option<String>,
    pub pid: Option<u32>,
    /// init / resolve / prepare / port / booting / database / web / agents / health / ready / restarting / error / stopped
    pub stage: String,
    pub stage_message: String,
    /// 启动阶段真实进度（0~100，由 Rust 实际里程碑驱动）
    pub progress: u8,
    pub last_error: Option<String>,
    pub log_path: Option<String>,
    pub jar_path: Option<String>,
    pub java_path: Option<String>,
    pub data_dir: Option<String>,
    pub restart_count: u32,
}

impl Default for BackendRuntimeStatus {
    fn default() -> Self {
        Self {
            running: false,
            ready: false,
            port: 0,
            base_url: None,
            pid: None,
            stage: "init".to_string(),
            stage_message: "正在准备启动本地服务…".to_string(),
            progress: 0,
            last_error: None,
            log_path: None,
            jar_path: None,
            java_path: None,
            data_dir: None,
            restart_count: 0,
        }
    }
}

struct RuntimeState {
    child: Option<Child>,
    status: BackendRuntimeStatus,
    generation: u64,
    restart_attempts: u32,
    user_stopped: bool,
}

impl RuntimeState {
    fn new() -> Self {
        Self {
            child: None,
            status: BackendRuntimeStatus::default(),
            generation: 0,
            restart_attempts: 0,
            user_stopped: false,
        }
    }
}

fn runtime_state() -> &'static Mutex<RuntimeState> {
    static STATE: OnceLock<Mutex<RuntimeState>> = OnceLock::new();
    STATE.get_or_init(|| Mutex::new(RuntimeState::new()))
}

fn java_binary_name() -> &'static str {
    if cfg!(windows) {
        "java.exe"
    } else {
        "java"
    }
}

/// Windows 下 `current_exe` 返回 `\\?\C:\...` 扩展路径；Java launcher / H2 不识别该前缀，统一剥掉
fn normalize_exe_path(path: PathBuf) -> PathBuf {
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

fn current_exe_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|error| format!("无法定位程序路径：{error}"))?;
    let exe = normalize_exe_path(exe);
    exe.parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "无法定位程序所在目录".to_string())
}

fn find_existing(candidates: Vec<PathBuf>) -> Option<PathBuf> {
    candidates.into_iter().find(|path| path.is_file())
}

fn resolve_jar_path(app: &AppHandle) -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("SUPER_SHELL_SERVER_JAR") {
        let candidate = PathBuf::from(path);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    let mut candidates = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        let resource_dir = normalize_exe_path(resource_dir);
        candidates.push(resource_dir.join("backend").join("super-shell-server.jar"));
        candidates.push(
            resource_dir
                .join("resources")
                .join("backend")
                .join("super-shell-server.jar"),
        );
    }
    if let Ok(exe_dir) = current_exe_dir() {
        candidates.push(exe_dir.join("backend").join("super-shell-server.jar"));
        candidates.push(
            exe_dir
                .join("resources")
                .join("backend")
                .join("super-shell-server.jar"),
        );
    }
    candidates.push(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("backend")
            .join("super-shell-server.jar"),
    );
    find_existing(candidates)
}

fn resolve_java_path(app: &AppHandle) -> Option<PathBuf> {
    if let Some(path) = std::env::var_os("SUPER_SHELL_JAVA") {
        let candidate = PathBuf::from(path);
        if candidate.is_file() {
            return Some(candidate);
        }
    }
    let java_name = java_binary_name();
    let mut candidates = Vec::new();
    if let Ok(resource_dir) = app.path().resource_dir() {
        let resource_dir = normalize_exe_path(resource_dir);
        candidates.push(
            resource_dir
                .join("backend")
                .join("runtime")
                .join("bin")
                .join(java_name),
        );
        candidates.push(
            resource_dir
                .join("resources")
                .join("backend")
                .join("runtime")
                .join("bin")
                .join(java_name),
        );
    }
    if let Ok(exe_dir) = current_exe_dir() {
        candidates.push(
            exe_dir
                .join("backend")
                .join("runtime")
                .join("bin")
                .join(java_name),
        );
        candidates.push(
            exe_dir
                .join("resources")
                .join("backend")
                .join("runtime")
                .join("bin")
                .join(java_name),
        );
    }
    candidates.push(
        Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("resources")
            .join("backend")
            .join("runtime")
            .join("bin")
            .join(java_name),
    );
    find_existing(candidates)
}

fn load_or_create_secret(data_dir: &Path) -> Result<String, String> {
    let secret_path = data_dir.join(".secret_key");
    if let Ok(existing) = fs::read_to_string(&secret_path) {
        let trimmed = existing.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    let mut bytes = [0u8; 32];
    getrandom::fill(&mut bytes).map_err(|error| format!("生成加密密钥失败：{error}"))?;
    let secret: String = bytes.iter().map(|byte| format!("{byte:02x}")).collect();
    fs::write(&secret_path, &secret).map_err(|error| format!("保存加密密钥失败：{error}"))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&secret_path, fs::Permissions::from_mode(0o600));
    }
    Ok(secret)
}

fn find_available_port() -> Result<u16, String> {
    for _ in 0..20 {
        let listener = TcpListener::bind(("127.0.0.1", 0))
            .map_err(|error| format!("无法分配本机端口：{error}"))?;
        if let Ok(address) = listener.local_addr() {
            return Ok(address.port());
        }
    }
    Err("无法分配到可用本机端口".to_string())
}

fn probe_health(port: u16) -> bool {
    let address = SocketAddr::from(([127, 0, 0, 1], port));
    let Ok(mut stream) = TcpStream::connect_timeout(&address, Duration::from_millis(450)) else {
        return false;
    };
    let _ = stream.set_read_timeout(Some(Duration::from_millis(1200)));
    let _ = stream.set_write_timeout(Some(Duration::from_millis(500)));
    let request = b"GET /api/health HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n";
    if stream.write_all(request).is_err() {
        return false;
    }
    let mut buffer = [0u8; 512];
    match stream.read(&mut buffer) {
        Ok(0) => false,
        Ok(length) => {
            let text = String::from_utf8_lossy(&buffer[..length]);
            text.contains(" 200 ") && (text.contains("\"UP\"") || text.contains("200 OK"))
        }
        Err(_) => false,
    }
}

fn rotate_log_if_needed(log_path: &Path) {
    if let Ok(metadata) = fs::metadata(log_path) {
        if metadata.len() > LOG_MAX_BYTES {
            let old_path = log_path.with_file_name("backend.log.1");
            let _ = fs::remove_file(&old_path);
            let _ = fs::rename(log_path, &old_path);
        }
    }
}

fn terminate_child(child: &mut Child) {
    let _ = child.kill();
    let _ = child.wait();
}

fn emit_status(app: &AppHandle, status: &BackendRuntimeStatus) {
    let _ = app.emit(EVENT_NAME, status);
}

fn set_error_status(state: &mut RuntimeState, message: String) -> BackendRuntimeStatus {
    state.child = None;
    state.status.running = false;
    state.status.ready = false;
    state.status.port = 0;
    state.status.base_url = None;
    state.status.last_error = Some(message.clone());
    state.status.stage = "error".to_string();
    state.status.stage_message = message;
    state.status.clone()
}

pub fn ensure_backend_started(app: AppHandle) -> Result<BackendRuntimeStatus, String> {
    start_inner(app, false, false)
}

#[tauri::command]
pub fn start_backend_runtime(
    app: AppHandle,
    force: Option<bool>,
) -> Result<BackendRuntimeStatus, String> {
    start_inner(app, force.unwrap_or(false), false)
}

#[tauri::command]
pub fn get_backend_runtime_status() -> BackendRuntimeStatus {
    match runtime_state().lock() {
        Ok(state) => state.status.clone(),
        Err(_) => BackendRuntimeStatus {
            stage: "error".to_string(),
            stage_message: "后端运行状态锁异常".to_string(),
            last_error: Some("后端运行状态锁异常".to_string()),
            ..BackendRuntimeStatus::default()
        },
    }
}

#[tauri::command]
pub fn stop_backend_runtime() -> BackendRuntimeStatus {
    stop_internal(None)
}

pub fn stop_backend_runtime_internal() {
    let _ = stop_internal(None);
}

fn stop_internal(app: Option<&AppHandle>) -> BackendRuntimeStatus {
    let snapshot = match runtime_state().lock() {
        Ok(mut state) => {
            state.generation = state.generation.wrapping_add(1);
            state.user_stopped = true;
            state.restart_attempts = 0;
            if let Some(mut child) = state.child.take() {
                terminate_child(&mut child);
            }
            state.status.running = false;
            state.status.ready = false;
            state.status.port = 0;
            state.status.base_url = None;
            state.status.pid = None;
            state.status.stage = "stopped".to_string();
            state.status.stage_message = "本地服务已停止".to_string();
            state.status.progress = 0;
            state.status.clone()
        }
        Err(_) => BackendRuntimeStatus::default(),
    };
    if let Some(app) = app {
        emit_status(app, &snapshot);
    }
    snapshot
}

fn start_inner(
    app: AppHandle,
    force: bool,
    auto_restart: bool,
) -> Result<BackendRuntimeStatus, String> {
    let mut state = runtime_state()
        .lock()
        .map_err(|_| "后端运行状态锁异常".to_string())?;

    /* 先清理已经退出的旧子进程，避免把僵尸进程当成运行中 */
    if let Some(child) = state.child.as_mut() {
        if let Ok(Some(_)) = child.try_wait() {
            state.child = None;
            state.status.running = false;
            state.status.ready = false;
        }
    }

    if force {
        state.generation = state.generation.wrapping_add(1);
        if let Some(mut child) = state.child.take() {
            terminate_child(&mut child);
        }
        state.user_stopped = false;
        state.restart_attempts = 0;
    } else if !auto_restart {
        if state.status.running {
            return Ok(state.status.clone());
        }
        state.user_stopped = false;
        state.restart_attempts = 0;
    }

    state.status.stage = "resolve".to_string();
    state.status.stage_message = "正在检查运行环境…".to_string();
    state.status.progress = 4;
    state.status.last_error = None;
    state.status.restart_count = state.restart_attempts;
    emit_status(&app, &state.status);

    let jar_path = match resolve_jar_path(&app) {
        Some(path) => path,
        None => {
            let message =
                "未找到内置后端服务包（backend/super-shell-server.jar），请重新安装或执行 pnpm backend:prepare 后打包"
                    .to_string();
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };
    let java_path = match resolve_java_path(&app) {
        Some(path) => path,
        None => {
            let message =
                "未找到内置 Java 17 运行时（backend/runtime/bin/java.exe），请重新安装或执行 pnpm backend:prepare 后打包"
                    .to_string();
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };

    state.status.stage = "prepare".to_string();
    state.status.stage_message = "正在准备数据目录…".to_string();
    state.status.progress = 15;
    emit_status(&app, &state.status);

    let exe_dir = match current_exe_dir() {
        Ok(dir) => dir,
        Err(message) => {
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };
    let data_dir = exe_dir.join("data");
    let db_dir = data_dir.join("db");
    let log_dir = data_dir.join("logs");
    if let Err(error) = fs::create_dir_all(&db_dir).and_then(|_| fs::create_dir_all(&log_dir)) {
        let message = format!("创建数据目录失败：{error}（{}）", data_dir.display());
        let status = set_error_status(&mut state, message);
        drop(state);
        emit_status(&app, &status);
        return Ok(status);
    }
    let secret = match load_or_create_secret(&data_dir) {
        Ok(secret) => secret,
        Err(message) => {
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };

    let log_path = log_dir.join("backend.log");
    rotate_log_if_needed(&log_path);
    let log_file = match OpenOptions::new().create(true).append(true).open(&log_path) {
        Ok(file) => file,
        Err(error) => {
            let message = format!("打开后端日志失败：{error}（{}）", log_path.display());
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };
    let stderr_file = match log_file.try_clone() {
        Ok(file) => file,
        Err(error) => {
            let message = format!("复制后端日志句柄失败：{error}");
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };

    state.status.stage = "port".to_string();
    state.status.stage_message = "正在寻找可用端口…".to_string();
    state.status.progress = 24;
    emit_status(&app, &state.status);

    let port = match find_available_port() {
        Ok(port) => port,
        Err(message) => {
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };
    let h2_path = db_dir
        .join("super_shell")
        .to_string_lossy()
        .replace('\\', "/");

    let mut command = Command::new(&java_path);
    command
        .arg("-Xms128m")
        .arg("-Xmx768m")
        .arg("-Dfile.encoding=UTF-8")
        .arg("-Dstdout.encoding=UTF-8")
        .arg("-Dstderr.encoding=UTF-8")
        .arg("-jar")
        .arg(&jar_path)
        .arg("--spring.profiles.active=prod")
        .arg("--server.address=127.0.0.1")
        .arg(format!("--server.port={port}"))
        .arg(format!("--super-shell.website.base-url={WEBSITE_BASE_URL}"))
        .env("SUPER_SHELL_SECRET_KEY", &secret)
        .env("SUPER_SHELL_H2_PATH", &h2_path)
        .env_remove("SERVER_PORT")
        .env_remove("SERVER__PORT")
        .env_remove("SERVER_ADDRESS")
        .env_remove("SERVER__ADDRESS")
        .env_remove("SPRING_PROFILES_ACTIVE")
        .current_dir(&exe_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(stderr_file));
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x08000000); // CREATE_NO_WINDOW
    }

    let log_start_offset = fs::metadata(&log_path).map(|meta| meta.len()).unwrap_or(0);

    state.status.stage = "booting".to_string();
    state.status.stage_message = "正在启动后端服务…".to_string();
    state.status.progress = 32;
    state.status.jar_path = Some(jar_path.display().to_string());
    state.status.java_path = Some(java_path.display().to_string());
    state.status.data_dir = Some(data_dir.display().to_string());
    state.status.log_path = Some(log_path.display().to_string());

    let child = match command.spawn() {
        Ok(child) => child,
        Err(error) => {
            let message = format!(
                "启动内置 Java 后端失败：{error}（{}）",
                java_path.display()
            );
            let status = set_error_status(&mut state, message);
            drop(state);
            emit_status(&app, &status);
            return Ok(status);
        }
    };

    let generation = state.generation.wrapping_add(1);
    state.generation = generation;
    let pid = child.id();
    state.child = Some(child);
    state.status.running = true;
    state.status.ready = false;
    state.status.port = port;
    state.status.base_url = Some(format!("http://127.0.0.1:{port}"));
    state.status.pid = Some(pid);
    state.status.last_error = None;
    state.status.progress = 36;
    state.status.restart_count = state.restart_attempts;
    let snapshot = state.status.clone();
    drop(state);

    emit_status(&app, &snapshot);
    let monitor_app = app.clone();
    let monitor_log_path = log_path.clone();
    thread::spawn(move || {
        monitor_backend(
            monitor_app,
            generation,
            port,
            monitor_log_path,
            log_start_offset,
        )
    });
    Ok(snapshot)
}

/// 增量读取后端启动日志，用真实里程碑驱动启动阶段（不依赖固定定时器）
struct LogTail {
    path: PathBuf,
    offset: u64,
    carry: String,
}

impl LogTail {
    fn new(path: PathBuf, offset: u64) -> Self {
        Self {
            path,
            offset,
            carry: String::new(),
        }
    }

    fn poll(&mut self) -> String {
        let Ok(mut file) = fs::File::open(&self.path) else {
            return String::new();
        };
        if file.seek(SeekFrom::Start(self.offset)).is_err() {
            return String::new();
        }
        let mut chunk = Vec::new();
        if file.read_to_end(&mut chunk).is_err() || chunk.is_empty() {
            return String::new();
        }
        self.offset = self.offset.saturating_add(chunk.len() as u64);
        self.carry.push_str(&String::from_utf8_lossy(&chunk));
        std::mem::take(&mut self.carry)
    }
}

fn update_stage(app: &AppHandle, generation: u64, stage: &str, message: &str, progress: u8) {
    let snapshot = match runtime_state().lock() {
        Ok(mut state) => {
            if state.generation != generation || state.child.is_none() {
                return;
            }
            state.status.stage = stage.to_string();
            state.status.stage_message = message.to_string();
            state.status.progress = progress;
            Some(state.status.clone())
        }
        Err(_) => None,
    };
    if let Some(snapshot) = snapshot {
        emit_status(app, &snapshot);
    }
}

fn monitor_backend(
    app: AppHandle,
    generation: u64,
    port: u16,
    log_path: PathBuf,
    log_start_offset: u64,
) {
    let deadline = Instant::now() + HEALTH_TIMEOUT;
    let mut tail = LogTail::new(log_path, log_start_offset);
    let mut database_seen = false;
    let mut web_seen = false;
    let mut agents_seen = false;
    let mut healthy_soon = false;

    loop {
        if Instant::now() >= deadline {
            handle_failure(
                &app,
                generation,
                "本地服务启动超时（超过 90 秒未通过健康检查）".to_string(),
            );
            return;
        }
        let exited = check_child_exited(&app, generation);
        if let Some(reason) = exited {
            handle_failure(&app, generation, reason);
            return;
        }

        /* 日志里程碑：数据库连接池 -> Web 容器 -> Spring 应用 -> 应用自定义启动完成 */
        let chunk = tail.poll();
        if !chunk.is_empty() {
            if !database_seen && chunk.contains("HikariPool-1 - ") {
                database_seen = true;
                if chunk.contains("Start completed") {
                    update_stage(&app, generation, "database", "正在加载数据库…", 55);
                } else if chunk.contains("Starting") {
                    update_stage(&app, generation, "database", "正在加载数据库…", 50);
                }
            }
            if database_seen && chunk.contains("Start completed") {
                update_stage(&app, generation, "database", "正在加载数据库…", 55);
            }
            if !web_seen && chunk.contains("Tomcat started on port") {
                web_seen = true;
                update_stage(&app, generation, "web", "正在启动 Web 服务…", 74);
            }
            if !agents_seen && chunk.contains("Started Application") {
                agents_seen = true;
                update_stage(&app, generation, "agents", "正在初始化智能服务…", 86);
            }
            if !healthy_soon && chunk.contains("启动成功") {
                healthy_soon = true;
                update_stage(&app, generation, "health", "正在确认服务就绪…", 94);
            }
        }

        if probe_health(port) {
            let snapshot = match runtime_state().lock() {
                Ok(mut state) => {
                    if state.generation != generation || state.child.is_none() {
                        return;
                    }
                    state.status.running = true;
                    state.status.ready = true;
                    state.status.port = port;
                    state.status.base_url = Some(format!("http://127.0.0.1:{port}"));
                    state.status.stage = "ready".to_string();
                    state.status.stage_message = "本地服务已就绪".to_string();
                    state.status.progress = 100;
                    state.status.last_error = None;
                    Some(state.status.clone())
                }
                Err(_) => None,
            };
            if let Some(snapshot) = snapshot {
                emit_status(&app, &snapshot);
            }
            break;
        }
        thread::sleep(Duration::from_millis(300));
    }

    loop {
        thread::sleep(Duration::from_secs(1));
        if let Some(reason) = check_child_exited(&app, generation) {
            handle_failure(&app, generation, reason);
            return;
        }
    }
}

/// 检查当前 generation 的子进程是否退出；退出了就把它移出状态并返回原因
fn check_child_exited(app: &AppHandle, generation: u64) -> Option<String> {
    let mut state = runtime_state().lock().ok()?;
    if state.generation != generation {
        return None;
    }
    let exited = match state.child.as_mut() {
        Some(child) => match child.try_wait() {
            Ok(Some(status)) => Some(format!("本地服务进程已退出（{status}）")),
            Ok(None) => None,
            Err(error) => Some(format!("检测本地服务进程状态失败：{error}")),
        },
        None => None,
    };
    if exited.is_some() {
        state.child = None;
    }
    if exited.is_some() {
        // 让前端在异步事件到达前轮询也能立刻看到掉线
        let mut snapshot = state.status.clone();
        snapshot.running = false;
        snapshot.ready = false;
        snapshot.stage = "restarting".to_string();
        snapshot.stage_message = "本地服务异常退出，正在恢复…".to_string();
        snapshot.progress = 28;
        let _ = app.emit(EVENT_NAME, &snapshot);
    }
    exited
}

fn handle_failure(app: &AppHandle, generation: u64, reason: String) {
    let (should_restart, snapshot) = match runtime_state().lock() {
        Ok(mut state) => {
            if state.generation != generation {
                return;
            }
            if let Some(mut child) = state.child.take() {
                terminate_child(&mut child);
            }
            state.status.running = false;
            state.status.ready = false;
            state.status.base_url = None;
            state.status.pid = None;
            state.status.last_error = Some(reason.clone());
            if !state.user_stopped && state.restart_attempts < 1 {
                state.restart_attempts += 1;
                state.status.restart_count = state.restart_attempts;
                state.status.stage = "restarting".to_string();
                state.status.stage_message = "本地服务异常退出，正在自动重启…".to_string();
                state.status.progress = 28;
                (true, Some(state.status.clone()))
            } else {
                state.status.port = 0;
                state.status.stage = "error".to_string();
                state.status.stage_message = format!("{reason}，请查看日志后重试");
                (false, Some(state.status.clone()))
            }
        }
        Err(_) => (false, None),
    };

    if let Some(snapshot) = snapshot {
        emit_status(app, &snapshot);
    }
    if should_restart {
        thread::sleep(Duration::from_millis(600));
        let app_clone = app.clone();
        thread::spawn(move || {
            let _ = start_inner(app_clone, false, true);
        });
    }
}
