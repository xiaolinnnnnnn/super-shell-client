/**
 * 应用设置（单一事实来源）
 *
 * 这里只放"用户可调、需要持久化"的偏好，不放运行时状态。
 * 默认值对齐 VS Code（`terminalConfiguration.ts` / `xtermTerminal.ts`）：
 * fontSize 14、lineHeight 1、letterSpacing 0、cursorStyle block、cursorBlink false、
 * scrollback 1000、drawBoldTextInBrightColors true、minimumContrastRatio 4.5。
 *
 * 组件不直接读字面量，一律通过 `useUiStore(s => s.settings.xxx)` 或
 * `useSettings()` 取值，便于设置项集中演进与迁移。
 */

export type CursorStyle = "block" | "underline" | "bar";

/** 右键：VS Code 的 terminal.integrated.rightClickBehavior + electerm 的 context/paste */
export type RightClickBehavior = "context" | "paste" | "selectWord";

export type BellStyle = "none" | "visual" | "sound";

export type RendererType = "webgl" | "canvas" | "dom";

/** mock：内置演示实现；http：直连 Java(Spring) 服务 */
export type ApiMode = "mock" | "http";

export interface AppSettings {
  /* ---------- 终端外观 ----------
   * 字体为硬编码纯等宽栈（见 utils/fonts.ts），不提供设置项 */
  terminalFontSize: number;
  terminalLineHeight: number;
  terminalLetterSpacing: number;
  cursorStyle: CursorStyle;
  cursorBlink: boolean;
  scrollback: number;
  /** 终端配色方案 id，见 services/terminal/terminalThemes.ts */
  terminalTheme: string;
  drawBoldTextInBrightColors: boolean;
  minimumContrastRatio: number;
  rendererType: RendererType;

  /* ---------- 终端交互 ---------- */
  /** electerm `copyWhenSelect` */
  copyOnSelect: boolean;
  rightClickBehavior: RightClickBehavior;
  /** 多行 / 超长内容粘贴前确认（electerm `disableConfirmForLargeClipboardContent` 的反向语义） */
  confirmMultilinePaste: boolean;
  bellStyle: BellStyle;
  smoothScroll: boolean;

  /* ---------- 会话 ---------- */
  autoReconnect: boolean;
  /** 新建终端时沿用的初始命令（留空表示不发送） */
  startupCommand: string;

  /* ---------- 服务端 ---------- */
  apiMode: ApiMode;
  apiBaseUrl: string;
}

export const DEFAULT_API_BASE_URL = "https://term.xiaolin.help";

/** 旧版本默认的本地服务地址（升级后统一迁移到线上服务） */
export const LEGACY_API_BASE_URLS = ["http://localhost:8091", "http://127.0.0.1:8091"];

export const DEFAULT_SETTINGS: AppSettings = {
  terminalFontSize: 14,
  terminalLineHeight: 1,
  terminalLetterSpacing: 0,
  cursorStyle: "block",
  cursorBlink: false,
  scrollback: 1000,
  terminalTheme: "vscode",
  drawBoldTextInBrightColors: true,
  minimumContrastRatio: 4.5,
  rendererType: "webgl",

  copyOnSelect: false,
  rightClickBehavior: "context",
  confirmMultilinePaste: true,
  bellStyle: "visual",
  smoothScroll: false,

  /* 连接意外中断后自动重连：默认关闭，断开时只提示，由用户在设置里显式打开 */
  autoReconnect: false,
  startupCommand: "",

  apiMode: "http",
  apiBaseUrl: DEFAULT_API_BASE_URL,
};

/** 输入范围约束（与 VS Code 设置 schema 对齐） */
export const SETTINGS_LIMITS = {
  terminalFontSize: { min: 6, max: 100 },
  terminalLineHeight: { min: 0, max: 5 },
  terminalLetterSpacing: { min: -5, max: 10 },
  scrollback: { min: 0, max: 100_000 },
  minimumContrastRatio: { min: 1, max: 21 },
} as const;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

/** 服务地址去空白、去尾部斜杠；旧版本地地址统一升级为线上服务地址 */
function normalizeApiBaseUrl(raw: unknown): string {
  const value = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  if (!value || LEGACY_API_BASE_URLS.includes(value)) return DEFAULT_API_BASE_URL;
  return value;
}

/** 把任意（可能来自旧版本 localStorage 的）值收敛成合法设置 */
export function normalizeSettings(input: unknown): AppSettings {
  const raw = {
    ...((input ?? {}) as Partial<AppSettings>),
  } as Partial<AppSettings> & { terminalFontFamily?: unknown };
  /* 终端字体已硬编码，丢弃旧版本 localStorage 里遗留的字段 */
  delete raw.terminalFontFamily;
  const merged = { ...DEFAULT_SETTINGS, ...raw };

  return {
    ...merged,
    terminalFontSize: clamp(
      Number(merged.terminalFontSize) || DEFAULT_SETTINGS.terminalFontSize,
      SETTINGS_LIMITS.terminalFontSize.min,
      SETTINGS_LIMITS.terminalFontSize.max,
    ),
    terminalLineHeight: clamp(
      Number(merged.terminalLineHeight) || DEFAULT_SETTINGS.terminalLineHeight,
      SETTINGS_LIMITS.terminalLineHeight.min,
      SETTINGS_LIMITS.terminalLineHeight.max,
    ),
    terminalLetterSpacing: clamp(
      Number(merged.terminalLetterSpacing) || 0,
      SETTINGS_LIMITS.terminalLetterSpacing.min,
      SETTINGS_LIMITS.terminalLetterSpacing.max,
    ),
    scrollback: clamp(
      Number(merged.scrollback) || 0,
      SETTINGS_LIMITS.scrollback.min,
      SETTINGS_LIMITS.scrollback.max,
    ),
    minimumContrastRatio: clamp(
      Number(merged.minimumContrastRatio) ||
        DEFAULT_SETTINGS.minimumContrastRatio,
      SETTINGS_LIMITS.minimumContrastRatio.min,
      SETTINGS_LIMITS.minimumContrastRatio.max,
    ),
    cursorStyle: (["block", "underline", "bar"] as const).includes(
      merged.cursorStyle as CursorStyle,
    )
      ? merged.cursorStyle
      : DEFAULT_SETTINGS.cursorStyle,
    rightClickBehavior: (
      ["context", "paste", "selectWord"] as const
    ).includes(merged.rightClickBehavior as RightClickBehavior)
      ? merged.rightClickBehavior
      : DEFAULT_SETTINGS.rightClickBehavior,
    bellStyle: (["none", "visual", "sound"] as const).includes(
      merged.bellStyle as BellStyle,
    )
      ? merged.bellStyle
      : DEFAULT_SETTINGS.bellStyle,
    rendererType: (["webgl", "canvas", "dom"] as const).includes(
      merged.rendererType as RendererType,
    )
      ? merged.rendererType
      : DEFAULT_SETTINGS.rendererType,
    apiMode:
      merged.apiMode === "mock" || merged.apiMode === "http"
        ? merged.apiMode
        : DEFAULT_SETTINGS.apiMode,
    apiBaseUrl: normalizeApiBaseUrl(merged.apiBaseUrl),
    terminalTheme:
      merged.terminalTheme?.trim() || DEFAULT_SETTINGS.terminalTheme,
  };
}
