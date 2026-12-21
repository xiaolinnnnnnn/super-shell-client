import { describe, expect, it } from "vitest";
import { concentricRadius, squirclePath } from "./squircle";

describe("squirclePath", () => {
  it("生成闭合路径且以圆角起点开始", () => {
    const d = squirclePath(120, 48, 18);
    expect(d.startsWith("M18 0")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
  });

  it("半径被夹到边长一半，不会越界", () => {
    const d = squirclePath(40, 40, 100);
    expect(d).toContain("M20 0");
  });

  it("零尺寸返回空字符串", () => {
    expect(squirclePath(0, 40, 8)).toBe("");
  });
});

describe("concentricRadius", () => {
  it("内层圆角 = 外层 − 内边距", () => {
    expect(concentricRadius(18, 6)).toBe(12);
    expect(concentricRadius(10, 16)).toBe(0);
  });
});
