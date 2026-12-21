import { isTauri } from "./tauriWindow";

/** 用系统默认浏览器打开外部链接（Tauri 走 opener 插件，浏览器调试走新标签页） */
export async function openExternalUrl(url: string): Promise<void> {
  if (isTauri) {
    try {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
      return;
    } catch {
      // 插件不可用时回退到 window.open
    }
  }
  window.open(url, "_blank", "noopener,noreferrer");
}
