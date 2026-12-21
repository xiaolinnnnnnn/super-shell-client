import type { AppSettings } from "../../types/settings";
import { TERMINAL_FONT_FAMILY } from "../../utils/fonts";

/** 从剪贴板读取纯文本（WebView / 非 https 环境下的降级实现） */
export async function readClipboardText(): Promise<string> {
  try {
    if (navigator.clipboard?.readText) {
      return await navigator.clipboard.readText();
    }
  } catch {
    // 权限被拒绝时走降级
  }
  const textarea = document.createElement("textarea");
  textarea.style.cssText =
    "position:fixed;top:-1000px;left:-1000px;opacity:0;pointer-events:none";
  document.body.appendChild(textarea);
  textarea.focus();
  const ok = document.execCommand("paste");
  const value = ok ? textarea.value : "";
  textarea.remove();
  return value;
}

/** 写纯文本到剪贴板 */
export async function writeClipboardText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // 继续降级
  }
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.style.cssText =
    "position:fixed;top:-1000px;left:-1000px;opacity:0;pointer-events:none";
  document.body.appendChild(textarea);
  textarea.select();
  const ok = document.execCommand("copy");
  textarea.remove();
  return ok;
}

/**
 * 终端选区清洗：xterm 会按整格补空格，复制时要把行尾空白与尾部空行去掉。
 * 与 VS Code 的 trimWhitespaceOnCopy 行为一致（默认开启）。
 */
export function trimTerminalSelection(raw: string): string {
  return raw
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+$/, ""))
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "");
}

/**
 * 粘贴文本归一化：CRLF → CR（终端回车），去掉末尾换行，
 * 避免"粘贴即执行"最后一条命令（electerm / Tabby 默认行为）。
 */
export function normalizePaste(raw: string): string {
  /* LF / CRLF / CR 统一成终端回车；末尾换行全部去掉（“粘贴即执行”的根因） */
  return raw
    .replace(/\r\n/g, "\r")
    .replace(/\n/g, "\r")
    .replace(/\r+$/, "");
}

/** 是否需要粘贴确认：多行或超长（electerm 的 500 字符阈值同款） */
export function needsPasteConfirm(text: string): boolean {
  return text.includes("\n") || text.includes("\r") || text.length > 500;
}

/** 由设置推导 xterm options（字段含义与 VS Code terminalConfiguration 对齐） */
export function buildTerminalOptions(settings: AppSettings) {
  return {
    /* 终端字体硬编码为纯等宽栈，不接受设置覆盖（避免比例字体把字符间距拉散） */
    fontFamily: TERMINAL_FONT_FAMILY,
    fontSize: settings.terminalFontSize,
    lineHeight: settings.terminalLineHeight,
    letterSpacing: settings.terminalLetterSpacing,
    cursorStyle: settings.cursorStyle,
    cursorBlink: settings.cursorBlink,
    cursorInactiveStyle: "outline" as const,
    scrollback: settings.scrollback,
    scrollSensitivity: 1,
    fastScrollSensitivity: 5,
    smoothScrollDuration: settings.smoothScroll ? 125 : 0,
    drawBoldTextInBrightColors: settings.drawBoldTextInBrightColors,
    minimumContrastRatio: settings.minimumContrastRatio,
    rightClickSelectsWord: settings.rightClickBehavior === "selectWord",
    macOptionIsMeta: false,
    altClickMovesCursor: true,
    allowProposedApi: true,
    convertEol: false,
    bellStyle: settings.bellStyle,
    tabStopWidth: 8,
    scrollOnEraseInDisplay: true,
  };
}
