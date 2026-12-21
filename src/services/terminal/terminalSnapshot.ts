import type { ITheme, Terminal } from "@xterm/xterm";

/**
 * 终端缓冲区 → 可渲染快照。
 *
 * 主题切换过场需要把 xterm 的 canvas / WebGL 画面替换成 DOM 文本
 * （canvas 无法被 cloneNode 复制）。纯文本会丢掉 ANSI 颜色，
 * 终端在过场里会"掉色"，所以这里按单元格还原前景 / 背景 / 粗体 / 斜体 / 下划线。
 *
 * 拆成两层：
 * - `readSnapshotRows`：从终端读单元格（依赖 xterm，不强求可测）；
 * - `cellsToHtml`：纯函数，把单元格重组为相邻同样式合并的 HTML（可单测）。
 */

export interface SnapshotCell {
  text: string;
  fg?: string;
  bg?: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
}

/* xterm 的 cell 颜色模式（CellData 常量） */
const MODE_DEFAULT = 0;
const MODE_P16 = 1;
const MODE_P256 = 2;
const MODE_RGB = 3;

/**
 * xterm 把颜色模式打包在属性 flags 的高位（CM_MASK = 0x3000000），
 * `getFgColorMode()` 因此可能返回 16777216 / 33554432 这类值，先归一到 0..3。
 */
function colorMode(raw: number): number {
  return raw > MODE_RGB ? (raw >> 24) & MODE_RGB : raw;
}

const ANSI_KEYS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
] as const satisfies ReadonlyArray<keyof ITheme>;

const BRIGHT_KEYS = [
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const satisfies ReadonlyArray<keyof ITheme>;

/** xterm 的 256 色阶梯（16-231 为 6×6×6 色立方，232-255 为灰阶） */
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255];

function toHex(r: number, g: number, b: number): string {
  const hex = (value: number) =>
    Math.max(0, Math.min(255, Math.round(value)))
      .toString(16)
      .padStart(2, "0");
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

function paletteColor(index: number, theme: ITheme): string | undefined {
  if (index < 0) return undefined;
  if (index < 8) return theme[ANSI_KEYS[index]];
  if (index < 16) return theme[BRIGHT_KEYS[index - 8]];
  if (index >= 232) {
    const level = 8 + (index - 232) * 10;
    return toHex(level, level, level);
  }
  const offset = index - 16;
  const r = CUBE_LEVELS[Math.floor(offset / 36) % 6];
  const g = CUBE_LEVELS[Math.floor(offset / 6) % 6];
  const b = CUBE_LEVELS[offset % 6];
  return toHex(r, g, b);
}

/**
 * 16 色模式下粗体默认映射到高亮色（xterm `drawBoldTextInBrightColors` 默认开）。
 */
function resolveColor(
  mode: number,
  value: number,
  theme: ITheme,
  kind: "fg" | "bg",
  bold: boolean,
): string | undefined {
  switch (colorMode(mode)) {
    case MODE_DEFAULT:
      return undefined;
    case MODE_P16: {
      const index = kind === "fg" && bold && value < 8 ? value + 8 : value;
      return paletteColor(index, theme);
    }
    case MODE_P256:
      return paletteColor(value, theme);
    case MODE_RGB:
      return `#${value.toString(16).padStart(6, "0")}`;
    default:
      return undefined;
  }
}

/** 读当前视口的单元格样式（不做任何渲染决策） */
export function readSnapshotRows(term: Terminal, theme: ITheme): SnapshotCell[][] {
  const buffer = term.buffer.active;
  const start = buffer.viewportY;
  const rows: SnapshotCell[][] = [];

  for (let y = start; y < start + term.rows; y += 1) {
    const line = buffer.getLine(y);
    const row: SnapshotCell[] = [];
    if (!line) {
      rows.push(row);
      continue;
    }
    for (let x = 0; x < term.cols; x += 1) {
      const cell = line.getCell(x);
      if (!cell) {
        row.push({ text: " " });
        continue;
      }
      /* 宽字符（CJK / emoji）占两格，后一格是占位，跳过即可 */
      if (cell.getWidth() === 0) continue;

      const bold = cell.isBold() !== 0;
      let fg = resolveColor(cell.getFgColorMode(), cell.getFgColor(), theme, "fg", bold);
      let bg = resolveColor(cell.getBgColorMode(), cell.getBgColor(), theme, "bg", false);
      /* 反显：前景背景对调，缺省侧用主题默认色补齐 */
      if (cell.isInverse() !== 0) {
        const foreground = fg ?? theme.foreground;
        fg = bg ?? theme.background;
        bg = foreground;
      }
      if (cell.isInvisible() !== 0) {
        fg = bg ?? theme.background;
      }

      const chars = cell.getChars();
      row.push({
        text: chars.length > 0 ? chars : " ",
        fg,
        bg,
        bold,
        italic: cell.isItalic() !== 0,
        underline: cell.isUnderline() !== 0,
      });
    }
    rows.push(row);
  }
  return rows;
}

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
};

function escapeHtml(text: string): string {
  return text.replace(/[&<>"]/g, (char) => HTML_ESCAPES[char]);
}

function styleOf(cell: SnapshotCell): string {
  const parts: string[] = [];
  if (cell.fg) parts.push(`color:${cell.fg}`);
  if (cell.bg) parts.push(`background-color:${cell.bg}`);
  if (cell.bold) parts.push("font-weight:700");
  if (cell.italic) parts.push("font-style:italic");
  if (cell.underline) parts.push("text-decoration:underline");
  return parts.join(";");
}

/**
 * 单元格 → HTML。
 * 相邻同样式单元格合并成一段 `<span>`：一行几十个 `<span>` 足够，不必逐字符。
 */
export function cellsToHtml(rows: SnapshotCell[][]): string {
  return rows
    .map((row) => {
      let html = "";
      let run: SnapshotCell[] = [];

      const flush = () => {
        if (run.length === 0) return;
        const style = styleOf(run[0]);
        const text = escapeHtml(run.map((cell) => cell.text).join(""));
        html += style ? `<span style="${style}">${text}</span>` : text;
        run = [];
      };

      for (const cell of row) {
        if (run.length > 0 && styleOf(cell) !== styleOf(run[0])) flush();
        run.push(cell);
      }
      flush();
      return html;
    })
    .join("\n");
}
