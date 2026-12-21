import { describe, expect, it } from "vitest";
import { TERMINAL_FONT_FAMILY } from "./fonts";

describe("终端硬编码字体栈", () => {
  it("只含等宽字体与中文回退，不含比例字体 Inter", () => {
    expect(TERMINAL_FONT_FAMILY).not.toMatch(/Inter/i);
    expect(TERMINAL_FONT_FAMILY.startsWith('"SF Mono", Menlo, Monaco')).toBe(true);
    expect(TERMINAL_FONT_FAMILY).toContain("Cascadia Mono");
    expect(TERMINAL_FONT_FAMILY).toContain("Consolas");
  });

  it("以 monospace 收尾并带中文回退，避免中文缺字", () => {
    expect(TERMINAL_FONT_FAMILY.endsWith("monospace")).toBe(true);
    expect(TERMINAL_FONT_FAMILY).toContain("PingFang SC");
    expect(TERMINAL_FONT_FAMILY).toContain("Noto Sans SC");
    expect(TERMINAL_FONT_FAMILY).toContain("Microsoft YaHei");
  });
});
