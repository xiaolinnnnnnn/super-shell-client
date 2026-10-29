import { getCurrentWindow } from "@tauri-apps/api/window";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** 非 Tauri 环境（纯浏览器调试）下为 null，调用方一律用可选链。 */
export const windowApi = isTauri ? getCurrentWindow() : null;
