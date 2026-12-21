import { describe, expect, it } from "vitest";
import {
  addLeaf,
  collectLeafIds,
  countLeaves,
  createLeaf,
  layoutBranch,
  moveLeaf,
  removeLeaf,
} from "./editorGrid";
import type { GridNode } from "../types/terminal";

const leaf = (id: string) => createLeaf(id) as GridNode;

describe("editorGrid", () => {
  it("单分组向右拆分：同轴插入且等分", () => {
    const root = addLeaf(leaf("a"), "a", "right", "b");
    expect(root.type).toBe("branch");
    if (root.type !== "branch") return;
    expect(root.orientation).toBe("horizontal");
    expect(collectLeafIds(root)).toEqual(["a", "b"]);
    expect(layoutBranch(root, 1000)).toEqual([500, 500]);
  });

  it("跨轴拆分：参考分组被包进新分支（形成 2D 网格）", () => {
    const right = addLeaf(leaf("a"), "a", "right", "b");
    const down = addLeaf(right, "b", "down", "c");
    expect(down.type).toBe("branch");
    if (down.type !== "branch") return;
    expect(down.orientation).toBe("horizontal");
    expect(collectLeafIds(down)).toEqual(["a", "b", "c"]);
    const inner = down.children[1];
    expect(inner.type).toBe("branch");
    if (inner.type === "branch") {
      expect(inner.orientation).toBe("vertical");
      expect(collectLeafIds(inner)).toEqual(["b", "c"]);
    }
  });

  it("移除分组时相邻分组吸收尺寸；只剩一个分组时拒绝删除", () => {
    const three = addLeaf(
      addLeaf(leaf("a"), "a", "right", "b"),
      "b",
      "right",
      "c",
    );
    const afterRemove = removeLeaf(three, "b");
    expect(afterRemove && collectLeafIds(afterRemove)).toEqual(["a", "c"]);
    expect(removeLeaf(leaf("a"), "a")).toEqual(leaf("a"));
  });

  it("整组搬家：同轴只重排，不改变分组数量与尺寸之和", () => {
    const three = addLeaf(
      addLeaf(leaf("a"), "a", "right", "b"),
      "b",
      "right",
      "c",
    );
    const moved = moveLeaf(three, "a", "c", "right");
    expect(moved && collectLeafIds(moved)).toEqual(["b", "c", "a"]);
    expect(countLeaves(moved)).toBe(3);
    if (moved?.type === "branch") {
      expect(layoutBranch(moved, 900).reduce((a, b) => a + b, 0)).toBe(900);
    }
  });

  it("整组搬到另一条轴：先移除再插入", () => {
    const three = addLeaf(
      addLeaf(leaf("a"), "a", "right", "b"),
      "a",
      "down",
      "c",
    );
    const moved = moveLeaf(three, "c", "b", "left");
    expect(moved && collectLeafIds(moved)).toContain("c");
    expect(countLeaves(moved)).toBe(3);
  });
});
