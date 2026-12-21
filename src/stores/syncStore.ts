import { create } from "zustand";
import { setApiBaseUrl } from "../services/api/http/client";
import { fetchSyncVersion, probeHealth } from "../services/api/http/sync";
import { changedSections, SYNC_SECTIONS, type SyncSection } from "../utils/syncSections";
import { userFacingMessage } from "../utils/userMessage";
import { useAuthStore } from "./authStore";
import { useChatStore } from "./chatStore";
import { useServerStore } from "./serverStore";
import { toast } from "./toastStore";
import { useUiStore } from "./uiStore";

/**
 * 后端连接状态与数据热更新
 *
 * <p>核心场景：客户端先启动、后端后启动（或后端重启）。
 * <ul>
 *   <li>连接探测：后端不可达时按退避节奏反复探测 {@code /api/health}，一旦恢复立即全量对齐；</li>
 *   <li>热更新：在线时定时拉取 {@code /api/v1/sync/version} 的分域指纹，
 *       只刷新发生变化的数据域（用户资料 / SSH 配置 / 模型 / 智能体 / 会话 / 消息）；</li>
 *   <li>降级：旧服务端没有分域指纹接口时，退回周期全量刷新（各 store 内部做等值判断，不抖动）。</li>
 * </ul>
 */

export type BackendPhase = "idle" | "connecting" | "online" | "offline";

export interface SyncState {
  phase: BackendPhase;
  /** 服务端是否支持分域指纹（false = 旧服务端，退化为周期全量刷新） */
  versioned: boolean;
  /** 最近一次成功对齐 / 应用变更的时间戳（毫秒） */
  lastSyncedAt: number | null;
}

export const useSyncStore = create<SyncState>(() => ({
  phase: "idle",
  versioned: true,
  lastSyncedAt: null,
}));

const POLL_ACTIVE_MS = 2_500;
const POLL_HIDDEN_MS = 10_000;
const POLL_FALLBACK_ACTIVE_MS = 8_000;
const POLL_FALLBACK_HIDDEN_MS = 20_000;
const OFFLINE_BASE_MS = 800;
const OFFLINE_MAX_MS = 5_000;

function refreshBySection(sections: SyncSection[]): Promise<boolean> {
  const jobs: Promise<boolean>[] = [];
  if (sections.includes("user")) {
    jobs.push(useAuthStore.getState().refreshProfile());
  }
  if (sections.includes("ssh")) {
    jobs.push(useServerStore.getState().load({ silent: true }));
  }
  if (sections.includes("models") || sections.includes("agents")) {
    jobs.push(useChatStore.getState().refreshCatalog());
  }
  if (sections.includes("sessions") || sections.includes("messages")) {
    jobs.push(useChatStore.getState().refreshSessions());
  }
  if (sections.includes("messages")) {
    jobs.push(useChatStore.getState().syncMessages());
  }
  return Promise.all(jobs).then((results) => results.every(Boolean));
}

/** 全量对齐所有数据域（连接恢复 / 首次连接） */
async function synchronizeAll(): Promise<boolean> {
  const [profileOk, serversOk, chatOk] = await Promise.all([
    useAuthStore.getState().refreshProfile(),
    useServerStore.getState().load({ silent: true }),
    useChatStore.getState().resync(),
  ]);
  if (!profileOk || !serversOk) return false;
  return chatOk;
}

/** 立即触发一次同步检查（状态栏点击重试 / 手动刷新） */
let triggerNow: (() => void) | null = null;

export function requestBackendSyncNow(): void {
  triggerNow?.();
}

/**
 * 启动后端同步监测（仅登录后调用；返回清理函数）
 *
 * <p>mock 演示模式不访问网络，只做一次本地数据加载。
 */
export function startBackendSync(): () => void {
  const settings = useUiStore.getState().settings;

  if (settings.apiMode !== "http") {
    triggerNow = null;
    useSyncStore.setState({ phase: "online", versioned: false, lastSyncedAt: Date.now() });
    void useServerStore.getState().load();
    void useChatStore.getState().init();
    return () => {
      useSyncStore.setState({ phase: "idle" });
    };
  }

  setApiBaseUrl(settings.apiBaseUrl);
  useSyncStore.setState({ phase: "connecting", versioned: true, lastSyncedAt: null });

  let disposed = false;
  let timer: number | null = null;
  let inFlight = false;
  /** 上次对齐时的服务端分域指纹；null 表示下一次连接需要全量对齐 */
  let baseline: Record<string, string> | null = null;
  let offlineAttempt = 0;
  /** 是否经历过不可用，用于恢复后只提示一次 */
  let hadDisconnect = false;

  const pollDelay = () => {
    const hidden = typeof document !== "undefined" && document.hidden;
    const versioned = useSyncStore.getState().versioned;
    if (!versioned) {
      return hidden ? POLL_FALLBACK_HIDDEN_MS : POLL_FALLBACK_ACTIVE_MS;
    }
    return hidden ? POLL_HIDDEN_MS : POLL_ACTIVE_MS;
  };

  const offlineDelay = () => {
    offlineAttempt += 1;
    const exponent = Math.min(offlineAttempt - 1, 3);
    return Math.min(OFFLINE_MAX_MS, OFFLINE_BASE_MS * 2 ** exponent);
  };

  const markUnavailable = () => {
    hadDisconnect = true;
    baseline = null;
    if (!disposed) useSyncStore.setState({ phase: "offline" });
    return offlineDelay();
  };

  const markOnline = () => {
    offlineAttempt = 0;
    if (disposed) return;
    useSyncStore.setState({ phase: "online", lastSyncedAt: Date.now() });
    if (hadDisconnect) {
      hadDisconnect = false;
      toast.success("已连接服务", "数据已同步");
    }
  };

  const cycle = async (): Promise<number> => {
    if (disposed) return 0;
    const { phase, versioned } = useSyncStore.getState();

    /* ---------- 已在线：热更新 / 降级全量刷新 ---------- */
    if (phase === "online") {
      if (!versioned) {
        const ok = await refreshBySection(SYNC_SECTIONS);
        if (disposed) return 0;
        if (!ok) return markUnavailable();
        useSyncStore.setState({ lastSyncedAt: Date.now() });
        return pollDelay();
      }

      const result = await fetchSyncVersion();
      if (disposed) return 0;

      if (result.status === "ok") {
        const changed = changedSections(baseline, result.version.sections);
        if (changed.length === 0) return pollDelay();
        const ok = await refreshBySection(changed);
        if (disposed) return 0;
        if (!ok) return markUnavailable();
        baseline = result.version.sections;
        useSyncStore.setState({ lastSyncedAt: Date.now() });
        return pollDelay();
      }
      if (result.status === "unsupported") {
        useSyncStore.setState({ versioned: false });
        const ok = await refreshBySection(SYNC_SECTIONS);
        if (disposed) return 0;
        if (!ok) return markUnavailable();
        baseline = null;
        useSyncStore.setState({ lastSyncedAt: Date.now() });
        return pollDelay();
      }
      if (result.status === "unauthorized") {
        /* 登录态失效：全局 401 回调通常会清会话；未触发时保持慢速等待状态变化 */
        return OFFLINE_MAX_MS;
      }
      return markUnavailable();
    }

    /* ---------- 连接中 / 离线：健康探测 + 恢复后全量对齐 ---------- */
    const reachable = await probeHealth();
    if (disposed) return 0;
    if (!reachable) return markUnavailable();

    const result = await fetchSyncVersion();
    if (disposed) return 0;
    if (result.status === "unauthorized") return OFFLINE_MAX_MS;

    let sections: Record<string, string> | null = null;
    if (result.status === "ok") {
      sections = result.version.sections;
      if (!useSyncStore.getState().versioned) {
        useSyncStore.setState({ versioned: true });
      }
    } else if (result.status === "unsupported") {
      useSyncStore.setState({ versioned: false });
    } else {
      return markUnavailable();
    }

    const ok = await synchronizeAll();
    if (disposed) return 0;
    if (!ok) return markUnavailable();
    baseline = sections;
    markOnline();
    return pollDelay();
  };

  const schedule = (delay: number) => {
    if (disposed) return;
    if (timer !== null) window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = null;
      void run();
    }, Math.max(0, delay));
  };

  const run = async () => {
    if (disposed || inFlight) return;
    inFlight = true;
    let delay = POLL_ACTIVE_MS;
    try {
      delay = await cycle();
    } catch (error) {
      if (!disposed) {
        console.debug("[sync] 后端同步异常", userFacingMessage(error instanceof Error ? error.message : "", "同步失败"));
        delay = markUnavailable();
      }
    } finally {
      inFlight = false;
      if (!disposed) schedule(delay);
    }
  };

  const onVisibilityChange = () => {
    if (disposed || typeof document === "undefined" || document.hidden) return;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (!inFlight) void run();
  };
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", onVisibilityChange);
  }

  triggerNow = () => {
    if (disposed || inFlight) return;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    void run();
  };

  /* 延后一拍启动：开发模式 StrictMode 的双调用里第一次会被立即清理，避免重复请求 */
  schedule(0);

  return () => {
    disposed = true;
    triggerNow = null;
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
    useSyncStore.setState({ phase: "idle" });
  };
}
