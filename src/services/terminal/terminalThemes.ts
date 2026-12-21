import type { ITheme } from "@xterm/xterm";
import type { ThemeName } from "../../stores/uiStore";

/**
 * 终端配色方案。
 *
 * VS Code 方案取 `terminalColorRegistry.ts` 的默认值 + dark_modern/light_modern
 * 主题覆盖，ANSI 16 色与光标 / 选区一律按官方值，背景取工作台编辑器底色，
 * 避免终端区域出现一块与编辑器不同色的矩形。
 *
 * 其余方案参考 electerm `common/theme-defaults.js` 的常用配色，作为纯前端可选主题；
 * 它们不参与 UI 主题切换，深色方案在浅色外观下也保持自身背景。
 */

export type TerminalThemeAppearance = "dark" | "light";

export interface TerminalThemeDefinition {
  id: string;
  name: string;
  /** 跟随工作台外观（VS Code 方案） */
  followAppearance?: boolean;
  theme: ITheme;
  light?: ITheme;
}

/** VS Code Dark Modern / Light Modern（terminalColorRegistry + theme-defaults） */
const VSCODE_DARK: ITheme = {
  /* 默认终端背景：比工作区 #131315 略亮的冷调近黑，比侧栏 / AI 面板更深，与周围区分开 */
  background: "#17171a",
  foreground: "#cccccc",
  cursor: "#cccccc",
  cursorAccent: "#17171a",
  /* 选区原为 VS Code 的 #264F78（蓝）：三色系统里换成中性白叠加 */
  selectionBackground: "#ffffff38",
  selectionInactiveBackground: "#ffffff24",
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

const VSCODE_LIGHT: ITheme = {
  background: "#ffffff",
  foreground: "#3b3b3b",
  cursor: "#1f1f1f",
  cursorAccent: "#ffffff",
  selectionBackground: "#1f1f1f29",
  selectionInactiveBackground: "#1f1f1f14",
  black: "#000000",
  red: "#cd3131",
  green: "#107c10",
  yellow: "#949800",
  blue: "#0451a5",
  magenta: "#bc05bc",
  cyan: "#0598bc",
  white: "#555555",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#14ce14",
  brightYellow: "#b5ba00",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#a5a5a5",
};

/** 只声明差异色的常见方案：未声明的键继承 VS Code 深色 ANSI */
const withDarkBase = (theme: ITheme): ITheme => ({ ...VSCODE_DARK, ...theme });

export const TERMINAL_THEMES: TerminalThemeDefinition[] = [
  {
    id: "vscode",
    name: "VS Code（跟随外观）",
    followAppearance: true,
    theme: VSCODE_DARK,
    light: VSCODE_LIGHT,
  },
  {
    id: "one-dark",
    name: "One Dark",
    theme: withDarkBase({
      background: "#282c34",
      foreground: "#abb2bf",
      cursor: "#528bff",
      cursorAccent: "#282c34",
      selectionBackground: "#3e4451",
      black: "#1e2127",
      red: "#e06c75",
      green: "#98c379",
      yellow: "#d19a66",
      blue: "#61afef",
      magenta: "#c678dd",
      cyan: "#56b6c2",
      white: "#abb2bf",
      brightBlack: "#5c6370",
      brightRed: "#e06c75",
      brightGreen: "#98c379",
      brightYellow: "#e5c07b",
      brightBlue: "#61afef",
      brightMagenta: "#c678dd",
      brightCyan: "#56b6c2",
      brightWhite: "#ffffff",
    }),
  },
  {
    id: "dracula",
    name: "Dracula",
    theme: withDarkBase({
      background: "#282a36",
      foreground: "#f8f8f2",
      cursor: "#f8f8f2",
      cursorAccent: "#282a36",
      selectionBackground: "#44475a",
      black: "#21222c",
      red: "#ff5555",
      green: "#50fa7b",
      yellow: "#f1fa8c",
      blue: "#bd93f9",
      magenta: "#ff79c6",
      cyan: "#8be9fd",
      white: "#f8f8f2",
      brightBlack: "#6272a4",
      brightRed: "#ff6e6e",
      brightGreen: "#69ff94",
      brightYellow: "#ffffa5",
      brightBlue: "#d6acff",
      brightMagenta: "#ff92df",
      brightCyan: "#a4ffff",
      brightWhite: "#ffffff",
    }),
  },
  {
    id: "nord",
    name: "Nord",
    theme: withDarkBase({
      background: "#2e3440",
      foreground: "#d8dee9",
      cursor: "#d8dee9",
      cursorAccent: "#2e3440",
      selectionBackground: "#434c5e",
      black: "#3b4252",
      red: "#bf616a",
      green: "#a3be8c",
      yellow: "#ebcb8b",
      blue: "#81a1c1",
      magenta: "#b48ead",
      cyan: "#88c0d0",
      white: "#e5e9f0",
      brightBlack: "#4c566a",
      brightRed: "#bf616a",
      brightGreen: "#a3be8c",
      brightYellow: "#ebcb8b",
      brightBlue: "#81a1c1",
      brightMagenta: "#b48ead",
      brightCyan: "#8fbcbb",
      brightWhite: "#eceff4",
    }),
  },
  {
    id: "monokai",
    name: "Monokai",
    theme: withDarkBase({
      background: "#272822",
      foreground: "#f8f8f2",
      cursor: "#f8f8f0",
      cursorAccent: "#272822",
      selectionBackground: "#49483e",
      black: "#272822",
      red: "#f92672",
      green: "#a6e22e",
      yellow: "#f4bf75",
      blue: "#66d9ef",
      magenta: "#ae81ff",
      cyan: "#a1efe4",
      white: "#f8f8f2",
      brightBlack: "#75715e",
      brightRed: "#f92672",
      brightGreen: "#a6e22e",
      brightYellow: "#f4bf75",
      brightBlue: "#66d9ef",
      brightMagenta: "#ae81ff",
      brightCyan: "#a1efe4",
      brightWhite: "#f9f8f5",
    }),
  },
  {
    id: "solarized-dark",
    name: "Solarized Dark",
    theme: withDarkBase({
      background: "#002b36",
      foreground: "#839496",
      cursor: "#93a1a1",
      cursorAccent: "#002b36",
      selectionBackground: "#073642",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#eee8d5",
      brightBlack: "#586e75",
      brightRed: "#cb4b16",
      brightGreen: "#586e75",
      brightYellow: "#657b83",
      brightBlue: "#839496",
      brightMagenta: "#6c71c4",
      brightCyan: "#93a1a1",
      brightWhite: "#fdf6e3",
    }),
  },
  {
    id: "solarized-light",
    name: "Solarized Light",
    theme: withDarkBase({
      background: "#fdf6e3",
      foreground: "#657b83",
      cursor: "#586e75",
      cursorAccent: "#fdf6e3",
      selectionBackground: "#eee8d5",
      black: "#073642",
      red: "#dc322f",
      green: "#859900",
      yellow: "#b58900",
      blue: "#268bd2",
      magenta: "#d33682",
      cyan: "#2aa198",
      white: "#93a1a1",
      brightBlack: "#93a1a1",
      brightRed: "#cb4b16",
      brightGreen: "#586e75",
      brightYellow: "#657b83",
      brightBlue: "#839496",
      brightMagenta: "#6c71c4",
      brightCyan: "#93a1a1",
      brightWhite: "#fdf6e3",
    }),
  },
  {
    id: "github-light",
    name: "GitHub Light",
    theme: withDarkBase({
      background: "#ffffff",
      foreground: "#24292f",
      cursor: "#24292f",
      cursorAccent: "#ffffff",
      selectionBackground: "#b4d8fd",
      black: "#24292f",
      red: "#cf222e",
      green: "#116329",
      yellow: "#9a6700",
      blue: "#0969da",
      magenta: "#8250df",
      cyan: "#1b7c83",
      white: "#6e7781",
      brightBlack: "#57606a",
      brightRed: "#a40e26",
      brightGreen: "#1a7f37",
      brightYellow: "#633c01",
      brightBlue: "#218bff",
      brightMagenta: "#a475f9",
      brightCyan: "#3192aa",
      brightWhite: "#8c959f",
    }),
  },
];

const FALLBACK = TERMINAL_THEMES[0];

export function getTerminalTheme(id: string): TerminalThemeDefinition {
  return TERMINAL_THEMES.find((item) => item.id === id) ?? FALLBACK;
}

/**
 * 解析成 xterm ITheme。
 * `appearance` 只影响 followAppearance 方案；固定配色的方案始终使用自身颜色。
 */
export function resolveTerminalTheme(
  id: string,
  appearance: ThemeName | TerminalThemeAppearance,
): ITheme {
  const definition = getTerminalTheme(id);
  const kind: TerminalThemeAppearance =
    appearance === "dark-modern" || appearance === "dark" ? "dark" : "light";
  if (definition.followAppearance) {
    return kind === "light" ? (definition.light ?? definition.theme) : definition.theme;
  }
  return definition.theme;
}

/** 设置页预览块用的三色（背景 / 前景 / 强调） */
export function terminalThemeSwatch(id: string, appearance: ThemeName): string[] {
  const theme = resolveTerminalTheme(id, appearance);
  return [
    theme.background ?? "#17171a",
    theme.foreground ?? "#cccccc",
    theme.blue ?? "#2472c8",
    theme.green ?? "#0dbc79",
    theme.red ?? "#cd3131",
  ];
}
