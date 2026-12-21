import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { setRuntimeBaseUrl } from "../services/api/http/client";
import { isTauri } from "../utils/tauriWindow";

export interface BackendRuntimeStatus {
  running: boolean;
  ready: boolean;
  port: number;
  baseUrl: string | null;
  pid: number | null;
  /** init / resolve / prepare / port / booting / database / web / agents / health / ready / restarting / error / stopped */
  stage: string;
  stageMessage: string;
  /** 启动阶段真实进度（0~100，由 Rust 实际里程碑驱动） */
  progress: number;
  lastError: string | null;
  logPath: string | null;
  jarPath: string | null;
  javaPath: string | null;
  dataDir: string | null;
  restartCount: number;
}

function defaultStatus(): BackendRuntimeStatus {
  return {
    running: false,
    ready: false,
    port: 0,
    baseUrl: null,
    pid: null,
    stage: "init",
    stageMessage: "正在准备启动本地服务…",
    progress: 0,
    lastError: null,
    logPath: null,
    jarPath: null,
    javaPath: null,
    dataDir: null,
    restartCount: 0,
  };
}

interface BackendRuntimeState {
  status: BackendRuntimeStatus;
  /** 当前是否健康就绪 */
  ready: boolean;
  /** 是否已完成首次启动门禁（后续重启不卸载主界面） */
  booted: boolean;
  starting: boolean;
  error: string | null;
  start: () => Promise<void>;
  retry: () => Promise<void>;
}

const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

let pollGeneration = 0;
let runnerPromise: Promise<void> | null = null;

function isFailedStage(status: BackendRuntimeStatus): boolean {
  return status.stage === "error" || status.stage === "stopped";
}

function applyStatus(status: BackendRuntimeStatus): void {
  const normalized: BackendRuntimeStatus = {
    ...defaultStatus(),
    ...status,
    progress: Number.isFinite(status.progress) ? Math.min(100, Math.max(0, status.progress)) : 0,
    baseUrl: status.baseUrl?.trim() || (status.port > 0 ? `http://127.0.0.1:${status.port}` : null),
  };
  if (normalized.ready && normalized.baseUrl) {
    setRuntimeBaseUrl(normalized.baseUrl);
    useBackendRuntimeStore.setState({
      status: normalized,
      ready: true,
      booted: true,
      starting: false,
      error: null,
    });
    return;
  }
  const failed = isFailedStage(normalized);
  useBackendRuntimeStore.setState((previous) => ({
    status: normalized,
    ready: false,
    booted: previous.booted,
    starting: !failed,
    error: failed ? normalized.lastError || normalized.stageMessage : null,
  }));
}

async function runRuntime(force: boolean): Promise<void> {
  if (!isTauri) {
    useBackendRuntimeStore.setState({
      status: { ...defaultStatus(), stage: "ready", stageMessage: "浏览器模式" },
      ready: true,
      booted: true,
      starting: false,
      error: null,
    });
    return;
  }
  if (runnerPromise && !force) {
    await runnerPromise;
    return;
  }

  const generation = ++pollGeneration;
  const task = (async () => {
    let unlisten: UnlistenFn | undefined;
    try {
      useBackendRuntimeStore.setState({ starting: true, error: null });
      /* Rust 在启动各真实阶段主动推送事件，轮询只作为兜底 */
      try {
        unlisten = await listen<BackendRuntimeStatus>("backend-runtime-status", (event) => {
          if (generation !== pollGeneration) return;
          applyStatus(event.payload);
        });
      } catch {
        /* 事件通道不可用时退回轮询 */
      }
      const initial = await invoke<BackendRuntimeStatus>("start_backend_runtime", { force });
      if (generation !== pollGeneration) return;
      applyStatus(initial);

      const deadline = Date.now() + 120_000;
      while (Date.now() < deadline) {
        const current = useBackendRuntimeStore.getState().status;
        if (current.ready || isFailedStage(current)) return;
        await delay(300);
        if (generation !== pollGeneration) return;
        const next = await invoke<BackendRuntimeStatus>("get_backend_runtime_status");
        if (generation !== pollGeneration) return;
        applyStatus(next);
      }
      if (generation === pollGeneration) {
        const latest = useBackendRuntimeStore.getState();
        if (!latest.ready) {
          useBackendRuntimeStore.setState({
            starting: false,
            error: "本地服务启动超时（超过 2 分钟），请查看日志后点击重试",
          });
        }
      }
    } catch (error) {
      if (generation !== pollGeneration) return;
      useBackendRuntimeStore.setState({
        starting: false,
        error: error instanceof Error ? error.message : "无法启动本地服务",
      });
    } finally {
      unlisten?.();
    }
  })();

  runnerPromise = task.finally(() => {
    if (pollGeneration === generation) runnerPromise = null;
  });
  await runnerPromise;
}

export const useBackendRuntimeStore = create<BackendRuntimeState>((set) => ({
  status: defaultStatus(),
  ready: false,
  booted: false,
  starting: false,
  error: null,
  start: () => runRuntime(false),
  retry: () => {
    setRuntimeBaseUrl(null);
    set({
      status: {
        ...defaultStatus(),
        stage: "resolve",
        stageMessage: "正在重新启动本地服务…",
        progress: 0,
      },
      ready: false,
      starting: true,
      error: null,
    });
    return runRuntime(true);
  },
}));
