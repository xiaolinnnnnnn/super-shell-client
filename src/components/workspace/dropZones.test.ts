import { describe, expect, it } from "vitest";
import {
  resolveDropZone,
  zoneOverlayStyle,
  zoneToDirection,
  type PaneRect,
} from "./dropZones";

const rect: PaneRect = { left: 0, top: 0, width: 1000, height: 600 };

describe("resolveDropZone", () => {
  it("中心区域不拆分", () => {
    expect(resolveDropZone(rect, 500, 300)).toBe("center");
    expect(resolveDropZone(rect, 400, 250)).toBe("center");
  });

  it("四条边分别吸附到对应方向", () => {
    expect(resolveDropZone(rect, 30, 300)).toBe("left");
    expect(resolveDropZone(rect, 970, 300)).toBe("right");
    expect(resolveDropZone(rect, 500, 20)).toBe("top");
    expect(resolveDropZone(rect, 500, 590)).toBe("bottom");
  });

  it("角落按归一化距离取更近的一条边", () => {
    // 左下角：离左缘 10px、离下缘 5px → 下边更近
    expect(resolveDropZone(rect, 10, 595)).toBe("bottom");
    // 左下角：离左缘 5px、离下缘 40px → 左边更近
    expect(resolveDropZone(rect, 5, 560)).toBe("left");
    // 右上角：离右缘 5px、离上缘 30px → 右边更近
    expect(resolveDropZone(rect, 995, 30)).toBe("right");
    // 右上角：离右缘 60px、离上缘 5px → 上边更近
    expect(resolveDropZone(rect, 940, 5)).toBe("top");
  });

  it("窄分组仍保留可用的吸附带（保底 40px）", () => {
    const narrow: PaneRect = { left: 100, top: 100, width: 120, height: 80 };
    expect(resolveDropZone(narrow, 110, 140)).toBe("left");
    expect(resolveDropZone(narrow, 160, 140)).toBe("center");
    expect(resolveDropZone(narrow, 210, 140)).toBe("right");
  });
});

describe("zone helpers", () => {
  it("方向映射", () => {
    expect(zoneToDirection("left")).toBe("left");
    expect(zoneToDirection("top")).toBe("up");
    expect(zoneToDirection("bottom")).toBe("down");
    expect(zoneToDirection("center")).toBeNull();
  });

  it("遮罩几何：边缘各占一半，中心覆盖全部", () => {
    expect(zoneOverlayStyle("left")).toMatchObject({ width: "50%", height: "100%" });
    expect(zoneOverlayStyle("bottom")).toMatchObject({ top: "50%", height: "50%" });
    expect(zoneOverlayStyle("center")).toMatchObject({ width: "100%", height: "100%" });
  });
});
