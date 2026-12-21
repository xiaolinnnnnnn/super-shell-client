import type { AppSettings } from "../../types/settings";
import type { ThemeName } from "../../stores/uiStore";
import { XtermEngine, type TerminalEngineHooks } from "./XtermEngine";

/**
 * 终端实例注册表。
 *
 * 终端实例不放进 Zustand（不可序列化），生命周期由"标签"而非"组件挂载"决定：
 * - `acquire` 幂等，标签在多分组之间搬家时复用同一实例；
 * - `dispose` 只在标签真正关闭时调用（见 terminalStore.closeTab）。
 */
const engines = new Map<string, XtermEngine>();

export interface AcquireOptions {
  tabId: string;
  settings: AppSettings;
  appearance: ThemeName;
  hooks?: TerminalEngineHooks;
}

export function acquireTerminal(options: AcquireOptions): XtermEngine {
  const existing = engines.get(options.tabId);
  if (existing) {
    existing.updateSettings(options.settings);
    existing.updateAppearance(options.appearance);
    if (options.hooks) existing.setHooks(options.hooks);
    return existing;
  }
  const engine = new XtermEngine(options);
  engines.set(options.tabId, engine);
  return engine;
}

export function getTerminal(tabId: string): XtermEngine | undefined {
  return engines.get(tabId);
}

export function focusTerminal(tabId: string): boolean {
  const engine = engines.get(tabId);
  if (!engine) return false;
  engine.focus();
  return true;
}

export function disposeTerminal(tabId: string): void {
  const engine = engines.get(tabId);
  if (!engine) return;
  engines.delete(tabId);
  engine.dispose();
}

export function disposeAllTerminals(): void {
  for (const id of [...engines.keys()]) disposeTerminal(id);
}

/** 所有已挂载终端（用于主题 / 字体全局热更新） */
export function allTerminals(): XtermEngine[] {
  return [...engines.values()];
}

/**
 * 同步刷新所有终端的配色。
 * 主题过场需要在拍摄 View Transition 快照之前完成 xterm 重绘，
 * 不能等 React 的 passive effect（否则终端会在过场结束后才变色）。
 */
export function applyThemeToAll(appearance: ThemeName): void {
  for (const engine of engines.values()) engine.updateAppearance(appearance);
}

/* 开发环境调试钩子：E2E 与手工排查都可以直接读终端缓冲区（生产包不会注入）。
 * 只读封装，不改变应用行为。 */
if (import.meta.env.DEV && typeof window !== "undefined") {
  (window as unknown as Record<string, unknown>).__xlTerminalRegistry = {
    get: getTerminal,
    all: allTerminals,
  };
}
