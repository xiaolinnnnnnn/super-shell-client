import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type {
  UpdateCache,
  UpdatePhase,
  UpdateRelease,
  UpdateRuntimeStatus,
} from "../types/update";
import { isTauri } from "../utils/tauriWindow";
import { readJson, writeJson } from "../utils/storage";
import { flushDualCache } from "../utils/dualCache";
import { useUiStore } from "./uiStore";
import { toast } from "./toastStore";

const CACHE_KEY = "update.cache.v1";
const UPDATE_EVENT = "update-status";
const UPDATE_CHECK_INTERVAL = 6 * 60 * 60 * 1000;
const FALLBACK_VERSION = "0.1.0";

const PHASES: UpdatePhase[] = [
  "idle",
  "checking",
  "up-to-date",
  "available",
  "downloading",
  "verifying",
  "installing",
  "error",
  "unsupported",
];

export interface UpdateState {
  currentVersion: string;
  supported: boolean;
  latestVersion: string | null;
  available: boolean;
  mandatory: boolean;
  minSupportedVersion: string | null;
  publishedAt: string | null;
  notes: string[];
  fileName: string | null;
  downloadUrl: string | null;
  size: number | null;
  sha256: string | null;
  phase: UpdatePhase;
  progress: number;
  message: string;
  error: string | null;
  checkedAt: number | null;
  changelog: UpdateRelease[];
  initialized: boolean;
  init: () => void;
  applyRuntimeStatus: (raw: UpdateRuntimeStatus) => void;
  check: (options?: { manual?: boolean; silent?: boolean }) => Promise<boolean>;
  startUpdate: () => Promise<void>;
  quitAndExit: () => Promise<void>;
}

let initialized = false;
let initializing = false;
let periodicTimer: number | null = null;
let lastCachePayload = "";

function buildTimeVersion(): string {
  try {
    return typeof __APP_VERSION__ === "string" && __APP_VERSION__ ? __APP_VERSION__ : FALLBACK_VERSION;
  } catch {
    return FALLBACK_VERSION;
  }
}

function normalizePhase(phase: string): UpdatePhase {
  return PHASES.includes(phase as UpdatePhase) ? (phase as UpdatePhase) : "idle";
}

function normalizeRelease(value: unknown): UpdateRelease | null {
  if (!value || typeof value !== "object") return null;
  const release = value as Partial<UpdateRelease>;
  if (typeof release.version !== "string" || !release.version.trim()) return null;
  return {
    version: release.version.trim(),
    publishedAt: typeof release.publishedAt === "string" ? release.publishedAt : null,
    mandatory: Boolean(release.mandatory),
    notes: Array.isArray(release.notes)
      ? release.notes.filter((note): note is string => typeof note === "string")
      : [],
  };
}

function normalizeReleases(value: unknown): UpdateRelease[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(normalizeRelease)
    .filter((release): release is UpdateRelease => release !== null);
}

function readCachedUpdate(): UpdateCache {
  const cached = readJson<Partial<UpdateCache>>(CACHE_KEY, {});
  const changelog = normalizeReleases(cached.changelog);
  return {
    changelog,
    latestVersion: typeof cached.latestVersion === "string" ? cached.latestVersion : null,
    publishedAt: typeof cached.publishedAt === "string" ? cached.publishedAt : null,
    notes: Array.isArray(cached.notes)
      ? cached.notes.filter((note): note is string => typeof note === "string")
      : [],
    updatedAt: typeof cached.updatedAt === "number" ? cached.updatedAt : 0,
  };
}

function persistCache(state: Pick<UpdateState, "changelog" | "latestVersion" | "publishedAt" | "notes">): void {
  if (state.changelog.length === 0) return;
  const cache: UpdateCache = {
    changelog: state.changelog,
    latestVersion: state.latestVersion,
    publishedAt: state.publishedAt,
    notes: state.notes,
    updatedAt: Date.now(),
  };
  const payload = JSON.stringify(cache);
  if (payload === lastCachePayload) return;
  lastCachePayload = payload;
  writeJson(CACHE_KEY, cache);
}

function errorMessage(error: unknown, fallback: string): string {
  if (typeof error === "string" && error.trim()) return error.trim();
  if (error instanceof Error && error.message.trim()) return error.message.trim();
  return fallback;
}

export function isUpdateBusy(phase: UpdatePhase): boolean {
  return phase === "downloading" || phase === "verifying" || phase === "installing";
}

export function shouldShowUpdateBanner(
  state: Pick<UpdateState, "supported" | "available" | "mandatory">,
): boolean {
  return state.supported && state.available && !state.mandatory;
}

export function shouldShowMandatoryModal(
  state: Pick<UpdateState, "supported" | "available" | "mandatory">,
): boolean {
  return state.supported && state.available && state.mandatory;
}

export function mergeRuntimeStatus(previous: UpdateState, raw: UpdateRuntimeStatus): Partial<UpdateState> {
  const phase = normalizePhase(raw.phase);
  const progress = Number.isFinite(raw.progress) ? Math.min(100, Math.max(0, Math.round(raw.progress))) : 0;
  const changelog = normalizeReleases(raw.changelog);
  return {
    currentVersion: raw.currentVersion?.trim() || previous.currentVersion || buildTimeVersion(),
    supported: Boolean(raw.supported),
    latestVersion: raw.latestVersion ?? null,
    available: Boolean(raw.available),
    mandatory: Boolean(raw.available && raw.mandatory),
    minSupportedVersion: raw.minSupportedVersion ?? null,
    publishedAt: raw.publishedAt ?? null,
    notes: Array.isArray(raw.notes)
      ? raw.notes.filter((note): note is string => typeof note === "string")
      : [],
    fileName: raw.fileName ?? null,
    downloadUrl: raw.downloadUrl ?? null,
    size: typeof raw.size === "number" && Number.isFinite(raw.size) ? raw.size : null,
    sha256: raw.sha256 ?? null,
    phase,
    progress,
    message: raw.message?.trim() || previous.message,
    error: raw.error ?? null,
    checkedAt: typeof raw.checkedAt === "number" ? raw.checkedAt : previous.checkedAt,
    changelog: changelog.length > 0 ? changelog : previous.changelog,
  };
}

export const useUpdateStore = create<UpdateState>((set, get) => ({
  currentVersion: buildTimeVersion(),
  supported: false,
  latestVersion: null,
  available: false,
  mandatory: false,
  minSupportedVersion: null,
  publishedAt: null,
  notes: [],
  fileName: null,
  downloadUrl: null,
  size: null,
  sha256: null,
  phase: "idle",
  progress: 0,
  message: "等待检查更新",
  error: null,
  checkedAt: null,
  changelog: [],
  initialized: false,

  init: () => {
    if (initialized || initializing) return;
    const cached = readCachedUpdate();
    lastCachePayload = cached.changelog.length > 0 ? JSON.stringify(cached) : "";
    set({
      currentVersion: buildTimeVersion(),
      changelog: cached.changelog,
      latestVersion: cached.latestVersion,
      publishedAt: cached.publishedAt,
      notes: cached.notes,
    });

    if (!isTauri) {
      initialized = true;
      set({ supported: false, phase: "unsupported", initialized: true, message: "当前运行形态不启用自动更新" });
      return;
    }

    initializing = true;
    void (async () => {
      try {
        await listen<UpdateRuntimeStatus>(UPDATE_EVENT, (event) => {
          useUpdateStore.getState().applyRuntimeStatus(event.payload);
        });
      } catch {
        /* 事件不可用时仅依赖命令返回值与手动检查 */
      }
      try {
        const initial = await invoke<UpdateRuntimeStatus>("get_update_state");
        useUpdateStore.getState().applyRuntimeStatus(initial);
      } catch {
        /* 初始状态失败时仍继续尝试检查更新 */
      }
      set({ initialized: true });
      initializing = false;
      initialized = true;
      if (get().supported) {
        void get().check({ silent: true });
        if (periodicTimer === null) {
          periodicTimer = window.setInterval(() => {
            void useUpdateStore.getState().check({ silent: true });
          }, UPDATE_CHECK_INTERVAL);
        }
      }
    })();
  },

  applyRuntimeStatus: (raw) => {
    const merged = mergeRuntimeStatus(get(), raw);
    set(merged);
    const phase = merged.phase ?? get().phase;
    if (!isUpdateBusy(phase)) {
      persistCache({
        changelog: merged.changelog ?? get().changelog,
        latestVersion: merged.latestVersion ?? get().latestVersion,
        publishedAt: merged.publishedAt ?? get().publishedAt,
        notes: merged.notes ?? get().notes,
      });
    }
  },

  check: async (options = {}) => {
    const manual = Boolean(options.manual);
    if (!isTauri) {
      if (manual) toast.info("检查更新", `当前版本 v${get().currentVersion}`);
      return false;
    }
    const state = get();
    if (!state.supported) {
      if (manual) {
        toast.info(
          "检查更新",
          state.phase === "unsupported"
            ? "当前运行形态不启用自动更新"
            : "当前版本暂不支持自动检查更新",
        );
      }
      return false;
    }
    if (isUpdateBusy(state.phase)) {
      if (manual) toast.info("更新进行中", state.message || "请稍候…");
      return false;
    }
    if (state.phase === "checking") {
      return false;
    }
    if (!options.silent) {
      set({ phase: "checking", message: "正在检查更新…", error: null });
    }
    try {
      const status = await invoke<UpdateRuntimeStatus>("check_for_update");
      get().applyRuntimeStatus(status);
      if (manual) {
        if (status.available) {
          if (!status.mandatory) {
            /* 常规更新：手动检查发现新版本时弹确认框，由用户点击「确定」后再下载安装 */
            const currentVersion = status.currentVersion?.trim() || get().currentVersion;
            const latestVersion = status.latestVersion?.trim() || "最新版本";
            useUiStore.getState().requestConfirm({
              title: "存在新版本，是否更新",
              message: `当前版本 v${currentVersion}，最新版本 v${latestVersion}。`,
              confirmLabel: "确定",
              cancelLabel: "取消",
              onConfirm: () => {
                void useUpdateStore.getState().startUpdate();
              },
            });
          }
          /* 重大改动由全局强制更新弹窗接管，不叠加普通确认框 */
        } else {
          toast.success("当前为最新版本");
        }
      }
      return Boolean(status.available);
    } catch (error) {
      const message = errorMessage(error, "检查更新失败，请稍后重试");
      const current = get();
      set({
        phase: current.available ? "available" : "error",
        error: message,
        message: current.available ? current.message : message,
        checkedAt: Date.now(),
      });
      if (manual) toast.error("检查更新失败", message);
      return false;
    }
  },

  startUpdate: async () => {
    if (!isTauri) return;
    const state = get();
    if (!state.supported) {
      toast.info("更新提示", "当前运行形态不启用自动更新");
      return;
    }
    if (!state.available) return;
    if (isUpdateBusy(state.phase)) return;
    try {
      await flushDualCache();
      const raw = await invoke<UpdateRuntimeStatus>("start_update_install");
      get().applyRuntimeStatus(raw);
    } catch (error) {
      const message = errorMessage(error, "启动更新失败，请稍后重试");
      set({ phase: get().available ? "available" : "error", error: message });
      toast.error("更新失败", message);
    }
  },

  quitAndExit: async () => {
    try {
      await flushDualCache();
      if (isTauri) await invoke("quit_app");
    } catch (error) {
      toast.error("退出失败", errorMessage(error, "无法退出应用，请手动关闭窗口"));
    }
  },
}));

/** 启动更新检查与事件监听（App 挂载时调用一次） */
export function initUpdateStore(): void {
  useUpdateStore.getState().init();
}
