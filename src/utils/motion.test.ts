import { describe, expect, it } from "vitest";
import { rubberBand } from "./motion";

describe("rubberBand", () => {
  it("越界距离越大，返回值仍小于输入且趋近 limit", () => {
    const small = rubberBand(10, 300);
    const large = rubberBand(100, 300);
    expect(small).toBeGreaterThan(0);
    expect(small).toBeLessThan(10);
    expect(large).toBeLessThan(100);
    expect(large).toBeLessThan(300);
    expect(large).toBeGreaterThan(small);
  });

  it("非正输入返回 0", () => {
    expect(rubberBand(0, 300)).toBe(0);
    expect(rubberBand(10, 0)).toBe(0);
  });
});
