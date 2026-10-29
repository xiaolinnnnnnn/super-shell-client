import type { ITheme } from "@xterm/xterm";
import type { ThemeName } from "../stores/uiStore";

/** VS Code 默认 ANSI 组（深色 / 浅色），见 DEV_PLAN §3.5 */
const DARK_ANSI = {
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#e5e5e5",
};

const LIGHT_ANSI = {
  black: "#000000",
  red: "#cd3131",
  green: "#00bc00",
  yellow: "#949800",
  blue: "#0451a5",
  magenta: "#bc05bc",
  cyan: "#0598bc",
  white: "#555555",
  brightBlack: "#666666",
  brightRed: "#cd3131",
  brightGreen: "#14ce14",
  brightYellow: "#b5ba00",
  brightBlue: "#0451a5",
  brightMagenta: "#bc05bc",
  brightCyan: "#0598bc",
  brightWhite: "#a5a5a5",
};

const read = (style: CSSStyleDeclaration, token: string) =>
  style.getPropertyValue(token).trim();

/**
 * 从当前主题的 CSS 变量生成 xterm 主题：切主题时只更新 options.theme，
 * 不清屏、不丢 scrollback（DEV_PLAN §3.5）。
 */
export function readTerminalTheme(theme: ThemeName): ITheme {
  const style = getComputedStyle(document.documentElement);
  return {
    background: read(style, "--xl-bg-editor"),
    foreground: read(style, "--xl-fg"),
    cursor: read(style, "--xl-fg"),
    cursorAccent: read(style, "--xl-bg-editor"),
    selectionBackground: read(style, "--xl-selection"),
    ...(theme === "light-modern" ? LIGHT_ANSI : DARK_ANSI),
  };
}
