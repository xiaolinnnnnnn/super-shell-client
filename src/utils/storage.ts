/** 只允许 UI 偏好落盘；域数据一律交给 Java 服务。统一走双级缓存（localStorage + data 目录） */
import { readRaw, writeRaw } from "./dualCache";

const PREFIX = "xl.";

export function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = readRaw(PREFIX + key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(key: string, value: unknown): void {
  writeRaw(PREFIX + key, JSON.stringify(value));
}
