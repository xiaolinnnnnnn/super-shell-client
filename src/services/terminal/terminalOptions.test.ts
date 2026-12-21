import { describe, expect, it } from "vitest";
import {
  buildTerminalOptions,
  needsPasteConfirm,
  normalizePaste,
  trimTerminalSelection,
} from "./terminalOptions";
import { DEFAULT_SETTINGS } from "../../types/settings";
import { TERMINAL_FONT_FAMILY } from "../../utils/fonts";
import { resolveTerminalTheme, TERMINAL_THEMES } from "./terminalThemes";

describe("终端输入归一化", () => {
  it("CRLF 归一为 CR，去掉末尾换行（避免粘贴即执行）", () => {
    expect(normalizePaste("ls\r\npwd\r\n")).toBe("ls\rpwd");
    expect(normalizePaste("echo hi\n")).toBe("echo hi");
    expect(normalizePaste("")).toBe("");
  });

  it("复制时去掉行尾补位空白与首尾空行", () => {
    expect(trimTerminalSelection("\nfoo   \nbar\t\n\n")).toBe("foo\nbar");
  });

  it("多行 / 超长粘贴需要确认", () => {
    expect(needsPasteConfirm("ls")).toBe(false);
    expect(needsPasteConfirm("ls\npwd")).toBe(true);
    expect(needsPasteConfirm("a".repeat(501))).toBe(true);
  });
});

describe("xterm 选项映射", () => {
  it("关键默认值与 VS Code 对齐", () => {
    const options = buildTerminalOptions(DEFAULT_SETTINGS);
    /* 终端字体硬编码为纯等宽栈，不随设置变化 */
    expect(options.fontFamily).toBe(TERMINAL_FONT_FAMILY);
    expect(options.fontFamily).not.toMatch(/Inter/i);
    expect(options.fontSize).toBe(14);
    expect(options.lineHeight).toBe(1);
    expect(options.cursorStyle).toBe("block");
    expect(options.cursorBlink).toBe(false);
    expect(options.scrollback).toBe(1000);
    expect(options.drawBoldTextInBrightColors).toBe(true);
    expect(options.minimumContrastRatio).toBe(4.5);
    expect(options.smoothScrollDuration).toBe(0);
  });

  it("设置改动会反映到选项", () => {
    const options = buildTerminalOptions({
      ...DEFAULT_SETTINGS,
      terminalFontSize: 18,
      cursorBlink: true,
      smoothScroll: true,
      rightClickBehavior: "selectWord",
    });
    expect(options.fontSize).toBe(18);
    expect(options.cursorBlink).toBe(true);
    expect(options.smoothScrollDuration).toBe(125);
    expect(options.rightClickSelectsWord).toBe(true);
  });
});

describe("终端配色", () => {
  it("VS Code 方案跟随外观", () => {
    expect(resolveTerminalTheme("vscode", "dark-modern").background).toBe("#17171a");
    expect(resolveTerminalTheme("vscode", "light-modern").background).toBe("#ffffff");
  });

  it("固定方案不随外观变化", () => {
    expect(resolveTerminalTheme("dracula", "dark-modern").background).toBe("#282a36");
    expect(resolveTerminalTheme("dracula", "light-modern").background).toBe("#282a36");
  });

  it("未知方案回落到 VS Code", () => {
    expect(resolveTerminalTheme("missing", "dark-modern").background).toBe(
      resolveTerminalTheme("vscode", "dark-modern").background,
    );
  });

  it("每个方案都包含 16 色与光标色", () => {
    for (const theme of TERMINAL_THEMES) {
      const resolved = resolveTerminalTheme(theme.id, "dark-modern");
      for (const key of ["black", "red", "brightWhite", "cursor", "selectionBackground"]) {
        expect(resolved[key as keyof typeof resolved], `${theme.id}.${key}`).toBeTruthy();
      }
    }
  });
});
