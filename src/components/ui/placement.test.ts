import { describe, expect, it } from "vitest";
import { resolveFlip } from "./placement";

describe("resolveFlip", () => {
  it("auto：下方放得下就朝下", () => {
    expect(resolveFlip("auto", 200, 400, 100)).toBe(false);
  });

  it("auto：下方放不下且上方更宽裕时朝上", () => {
    expect(resolveFlip("auto", 30, 400, 100)).toBe(true);
  });

  it("auto：两侧都放不下时选更宽裕的一侧", () => {
    expect(resolveFlip("auto", 20, 60, 100)).toBe(true);
    expect(resolveFlip("auto", 60, 20, 100)).toBe(false);
  });

  it("top：上方放得下就固定朝上（即使下方也放得下）", () => {
    expect(resolveFlip("top", 300, 200, 100)).toBe(true);
    // 修复场景：智能体下拉只有 1 项（31px），窗口较高时下方放得下，但仍应朝上
    expect(resolveFlip("top", 40, 120, 31)).toBe(true);
  });

  it("top：上方放不下且下方更宽裕时退回下方", () => {
    expect(resolveFlip("top", 400, 20, 100)).toBe(false);
  });
});
