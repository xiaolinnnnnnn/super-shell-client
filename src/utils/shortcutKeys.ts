/**
 * 应用级快捷键匹配（纯函数）。
 *
 * 单独抽出来的原因：xterm 会给自己的 textarea 挂 keydown，并停止事件传播；
 * 如果只在 window 上监听，焦点在终端里时 Ctrl+T / Ctrl+W / Ctrl+B 全部失效
 * （被当作控制字符发给 shell）。终端内核与主视图共用这一份匹配逻辑，
 * 引擎命中后把事件转成 `xl:shortcut` 自定义事件，主视图统一执行。
 */

export type ShortcutId =
  | "command-palette"
  | "settings"
  | "toggle-sidebar"
  | "toggle-aux"
  | "show-servers"
  | "show-quick-commands"
  | "new-terminal"
  | "close-terminal"
  | "split-right"
  | "split-down"
  | "focus-terminal"
  | "next-tab"
  | "prev-tab";

export function matchShortcut(event: KeyboardEvent): ShortcutId | null {
  if (event.key === "F1") return "command-palette";

  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return null;
  if (event.altKey) return null;

  const key = event.key.toLowerCase();
  const shift = event.shiftKey;

  if (!shift) {
    if (key === "b") return "toggle-sidebar";
    if (key === ",") return "settings";
    if (key === "t") return "new-terminal";
    if (key === "w") return "close-terminal";
    if (key === "k") return "command-palette";
    if (key === "`") return "focus-terminal";
    if (event.key === "PageDown") return "next-tab";
    if (event.key === "PageUp") return "prev-tab";
    return null;
  }

  if (key === "a") return "toggle-aux";
  if (key === "e") return "show-servers";
  if (key === "q") return "show-quick-commands";
  if (key === "p") return "command-palette";
  // Ctrl+Shift+5（部分布局下 event.key 为 "%"）
  if (key === "5" || event.key === "%") return "split-right";
  // Ctrl+Shift+3（部分布局下 event.key 为 "#"）
  if (key === "3" || event.key === "#") return "split-down";

  return null;
}
