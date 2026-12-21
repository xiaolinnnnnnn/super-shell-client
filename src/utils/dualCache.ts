/**
 * 双级本地缓存：localStorage（一级，同步读取）+ exe 同级 data 文件夹（二级，持久化兜底）。
 *
 * - 写：同时更新 localStorage 与 data 文件夹里的 <key>.json；
 * - 读：优先 localStorage，读不到（或内容损坏）再用 data 文件夹补齐并用内存快照兜底；
 * - 启动时 {@link hydrateDualCache} 先做双向对齐：data 缺失补写，localStorage 缺失回填，
 *   两边任何一侧被清空都能从另一侧恢复。
 */
import type { PersistStorage, StorageValue } from "zustand/middleware";
import { isTauri } from "./tauriWindow";

type InvokeFn = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;

/** 本应用所有持久化键统一以 xl. 开头（zustand persist 名称与 storage.ts 前缀） */
const APP_KEY_PREFIX = "xl.";

/** 最近一次已知的落盘值：既是 localStorage 的读取兜底，也用于去重避免重复写盘 */
const memory = new Map<string, string>();
/** 待同步到 data 文件夹的变更；null 表示删除 */
const pending = new Map<string, string | null>();
let worker: Promise<void> | null = null;
let invokeLoader: Promise<InvokeFn | null> | null = null;

export function isAppCacheKey(key: string): boolean {
  return key.startsWith(APP_KEY_PREFIX);
}

function getInvoke(): Promise<InvokeFn | null> {
  if (!isTauri) return Promise.resolve(null);
  if (!invokeLoader) {
    invokeLoader = import("@tauri-apps/api/core")
      .then((mod) => mod.invoke as InvokeFn)
      .catch(() => null);
  }
  return invokeLoader;
}

function kickWorker(): void {
  if (worker || pending.size === 0) return;
  worker = (async () => {
    try {
      while (pending.size > 0) {
        const entry = pending.entries().next().value as [string, string | null];
        const [key, value] = entry;
        pending.delete(key);
        const invoke = await getInvoke();
        if (!invoke) {
          pending.clear();
          return;
        }
        try {
          if (value === null) await invoke("cache_remove", { key });
          else await invoke("cache_write", { key, value });
        } catch {
          /* 安装目录不可写等异常：localStorage 仍保持有效，不打断交互 */
        }
      }
    } finally {
      worker = null;
      if (pending.size > 0) kickWorker();
    }
  })();
}

/** 等待队列中的磁盘镜像全部写完（退出登录 / 关闭窗口前调用） */
export async function flushDualCache(): Promise<void> {
  while (worker) {
    await worker;
  }
}

/** 同步读取：localStorage 优先；localStorage 缺失时回退到内存里保存的 data 副本并回填 */
export function readRaw(key: string): string | null {
  let local: string | null = null;
  try {
    local = window.localStorage.getItem(key);
  } catch {
    local = null;
  }
  if (local !== null) return local;
  const fallback = memory.get(key);
  if (fallback !== undefined) {
    try {
      window.localStorage.setItem(key, fallback);
    } catch {
      /* 隐私模式 / 配额不足：仍返回内存副本 */
    }
    return fallback;
  }
  return null;
}

/** 写入：localStorage 立即生效，同时异步镜像到 data 文件夹；值未变时不重复 IO */
export function writeRaw(key: string, raw: string): void {
  let local: string | null = null;
  try {
    local = window.localStorage.getItem(key);
  } catch {
    local = null;
  }
  const known = memory.get(key);
  if (local === raw && known === raw) return;

  memory.set(key, raw);
  if (local !== raw) {
    try {
      window.localStorage.setItem(key, raw);
    } catch {
      /* 隐私模式 / 配额不足：仍保留内存副本与 data 镜像 */
    }
  }
  if (known !== raw) {
    pending.set(key, raw);
    kickWorker();
  }
}

export function removeRaw(key: string): void {
  memory.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    /* ignore */
  }
  pending.set(key, null);
  kickWorker();
}

function parseJsonObject(raw: string | null): string | null {
  if (raw === null) return null;
  try {
    JSON.parse(raw);
    return raw;
  } catch {
    return null;
  }
}

/**
 * 应用启动时调用（必须在 React 渲染与 store 再次 rehydrate 之前 await）。
 *
 * 1. 读取 data 文件夹中的键列表；
 * 2. localStorage 中有合法值 → 以 localStorage 为准并回写 data（保证两侧一致且最新）；
 * 3. localStorage 缺失或损坏 → 从 data 读取并回填 localStorage。
 */
export async function hydrateDualCache(): Promise<void> {
  if (!isTauri) return;
  let invoke: InvokeFn | null = null;
  try {
    invoke = await getInvoke();
  } catch {
    invoke = null;
  }
  if (!invoke) return;

  let diskKeys: string[] = [];
  try {
    const listed = await invoke("cache_list");
    if (Array.isArray(listed)) {
      diskKeys = listed.filter(
        (key): key is string => typeof key === "string" && isAppCacheKey(key),
      );
    }
  } catch {
    return;
  }

  const localSnapshot = new Map<string, string>();
  try {
    for (let index = 0; index < window.localStorage.length; index += 1) {
      const key = window.localStorage.key(index);
      if (!key || !isAppCacheKey(key)) continue;
      const raw = window.localStorage.getItem(key);
      if (raw !== null) localSnapshot.set(key, raw);
    }
  } catch {
    /* localStorage 不可用：完全依赖 data 文件夹 */
  }

  const diskSet = new Set(diskKeys);
  for (const key of diskSet) {
    const localValid = parseJsonObject(localSnapshot.get(key) ?? null);
    if (localValid !== null) {
      memory.set(key, localValid);
      continue;
    }
    try {
      const value = await invoke("cache_read", { key });
      const diskValid = typeof value === "string" ? parseJsonObject(value) : null;
      if (diskValid !== null) {
        memory.set(key, diskValid);
        localSnapshot.set(key, diskValid);
        try {
          window.localStorage.setItem(key, diskValid);
        } catch {
          /* 内存副本仍可支撑本次运行 */
        }
      } else if (localSnapshot.has(key)) {
        localSnapshot.delete(key);
        try {
          window.localStorage.removeItem(key);
        } catch {
          /* ignore */
        }
      }
    } catch {
      /* 单个文件读取失败不影响其它键 */
    }
  }

  /* localStorage 为一级真源：把它的全部合法键同步到 data 文件夹 */
  for (const [key, raw] of [...localSnapshot.entries()]) {
    const valid = parseJsonObject(raw);
    if (valid === null) {
      localSnapshot.delete(key);
      try {
        window.localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
      continue;
    }
    memory.set(key, valid);
    pending.set(key, valid);
  }
  kickWorker();
  await flushDualCache();
}

/** zustand persist 的持久化存储适配：读写都经过双级缓存 */
export const dualPersistStorage: PersistStorage<unknown> = {
  getItem: (name: string): StorageValue<unknown> | null => {
    const raw = readRaw(name);
    if (raw === null) return null;
    try {
      return JSON.parse(raw) as StorageValue<unknown>;
    } catch {
      return null;
    }
  },
  setItem: (name: string, value: StorageValue<unknown>): void => {
    writeRaw(name, JSON.stringify(value));
  },
  removeItem: (name: string): void => {
    removeRaw(name);
  },
};
