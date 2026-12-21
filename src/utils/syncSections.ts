/**
 * 后端数据分域指纹对比（纯函数层，供热更新监测与单测使用）
 */

export type SyncSection =
  | "user"
  | "ssh"
  | "models"
  | "agents"
  | "sessions"
  | "messages";

export const SYNC_SECTIONS: SyncSection[] = [
  "user",
  "ssh",
  "models",
  "agents",
  "sessions",
  "messages",
];

/**
 * 对比前后指纹，返回发生变化的数据域。
 *
 * <p>`prev` 为空表示首次连接 / 断线重连，需要全量对齐；服务端未下发的分区忽略，
 * 避免旧服务端 / 部分升级时误判为每次都在变化。
 */
export function changedSections(
  prev: Record<string, string> | null,
  next: Record<string, string>,
): SyncSection[] {
  if (!prev) return SYNC_SECTIONS.filter((section) => next[section] !== undefined);
  return SYNC_SECTIONS.filter(
    (section) => next[section] !== undefined && prev[section] !== next[section],
  );
}
