import type {
  GridBranchNode,
  GridLeafNode,
  GridNode,
  GridOrientation,
  GroupDirection,
} from "../types/terminal";
import {
  distributeAxis,
  layoutAxis,
  type AxisItem,
} from "./splitLayout";

/**
 * 编辑器分组网格树。对齐 VS Code 的两层实现：
 * - grid.ts / gridview.ts 决定新分组插在哪条轴、哪个位置、拿多少尺寸；
 * - splitview.ts 负责轴上的尺寸分配（见 utils/splitLayout.ts）。
 *
 * 约束与 VS Code 一致：
 * - 最小分组尺寸 DEFAULT_EDITOR_MIN_DIMENSIONS = 220 x 70；
 * - 根轴方向只在“仅一个分组”时跟随本次分割方向；
 * - 同轴相邻插入；跨轴插入时把参考分组包进新分支（2D 网格来源）；
 * - 只剩一个分组时拒绝删除（editorPart.removeGroup 的 `if (this.count === 1) return`）；
 * - 分支只剩一个子节点时塌缩为子节点。
 */

export const MIN_GROUP_WIDTH = 220;
export const MIN_GROUP_HEIGHT = 70;

const newBranchId = () => `branch-${crypto.randomUUID()}`;

export const createLeaf = (id: string): GridLeafNode => ({ type: "leaf", id });

export function isHorizontal(direction: GroupDirection): boolean {
  return direction === "left" || direction === "right";
}

export function isAfter(direction: GroupDirection): boolean {
  return direction === "right" || direction === "down";
}

export function containsLeaf(node: GridNode, leafId: string): boolean {
  if (node.type === "leaf") return node.id === leafId;
  return node.children.some((child) => containsLeaf(child, leafId));
}

export function countLeaves(node: GridNode | null): number {
  if (!node) return 0;
  if (node.type === "leaf") return 1;
  return node.children.reduce((total, child) => total + countLeaves(child), 0);
}

export function collectLeafIds(node: GridNode | null): string[] {
  if (!node) return [];
  if (node.type === "leaf") return [node.id];
  return node.children.flatMap((child) => collectLeafIds(child));
}

/** 与编辑器分组方向一致的最小尺寸（branch 沿轴求和，垂直方向取最大值） */
export function minSizeOf(node: GridNode, orientation: GridOrientation): number {
  if (node.type === "leaf") {
    return orientation === "horizontal" ? MIN_GROUP_WIDTH : MIN_GROUP_HEIGHT;
  }
  const children = node.children.map((child) => minSizeOf(child, orientation));
  return node.orientation === orientation
    ? children.reduce((total, size) => total + size, 0)
    : Math.max(0, ...children);
}

const isDistributed = (sizes: number[]): boolean => {
  if (sizes.length < 2) return true;
  const min = Math.min(...sizes);
  const max = Math.max(...sizes);
  return max - min <= 2;
};

const equalSizes = (count: number, total: number): number[] => {
  if (count <= 0) return [];
  const base = Math.floor(total / count);
  return Array.from({ length: count }, (_, index) =>
    index === count - 1 ? total - base * (count - 1) : base,
  );
};

function itemsOf(
  branch: GridBranchNode,
  sizes: number[],
): AxisItem[] {
  return branch.children.map((child, index) => ({
    size: sizes[index] ?? 0,
    min: minSizeOf(child, branch.orientation),
    max: Number.POSITIVE_INFINITY,
  }));
}

/** sash 拖拽开始时快照的轴上视图（SplitView.onSashStart 的 sizes 快照） */
export function axisItems(
  branch: GridBranchNode,
  sizes: number[],
): AxisItem[] {
  return itemsOf(branch, sizes);
}

/**
 * 渲染用的轴上尺寸。VS Code 的 branch 在每次 layout 时会先 resize 再 distribute，
 * 这里保持同样的顺序，因此窗口缩放时编辑器分组先被挤压、再压缩给兄弟分组。
 */
export function layoutBranch(branch: GridBranchNode, total: number): number[] {
  const count = branch.children.length;
  if (count === 0) return [];
  if (total <= 0) return branch.children.map(() => 0);

  const stored =
    branch.sizes.length === count ? branch.sizes : equalSizes(count, total);
  const contentSize = stored.reduce((sum, size) => sum + size, 0);

  if (contentSize <= 0) return equalSizes(count, total);

  return layoutAxis(itemsOf(branch, stored), total);
}

/** sash 双击：可伸缩视图等分（SplitView.distributeViewSizes） */
export function distributeBranchSizes(
  branch: GridBranchNode,
  total: number,
): number[] {
  const start = layoutBranch(branch, total);
  return distributeAxis(itemsOf(branch, start), total);
}

function insertIntoBranch(
  branch: GridBranchNode,
  referenceId: string,
  direction: GroupDirection,
  leafId: string,
): GridNode {
  const index = branch.children.findIndex((child) =>
    child.type === "leaf"
      ? child.id === referenceId
      : containsLeaf(child, referenceId),
  );
  if (index < 0) return branch;

  const child = branch.children[index];
  const horizontal = isHorizontal(direction);
  const after = isAfter(direction);
  const orientation: GridOrientation = horizontal ? "horizontal" : "vertical";

  if (child.type === "branch") {
    const updated = insertIntoBranch(child, referenceId, direction, leafId);
    if (updated === child) return branch;
    const children = [...branch.children];
    children[index] = updated;
    return { ...branch, children };
  }

  // 参考分组本身是叶子：同轴插入兄弟，跨轴包一层新分支
  if (branch.orientation !== orientation) {
    const wrap: GridBranchNode = {
      type: "branch",
      id: newBranchId(),
      orientation,
      children: after ? [child, createLeaf(leafId)] : [createLeaf(leafId), child],
      sizes: [0, 0],
    };
    const children = [...branch.children];
    children[index] = wrap;
    return { ...branch, children };
  }

  const children = [...branch.children];
  const insertAt = after ? index + 1 : index;
  children.splice(insertAt, 0, createLeaf(leafId));

  const sizes = [...branch.sizes];
  const referenceSize = sizes[index] ?? 0;

  // Sizing.Auto：全部等分则继续等分（Distribute），否则参考分组对半（Split）
  if (isDistributed(branch.sizes)) {
    const contentSize = branch.sizes.reduce((sum, size) => sum + size, 0);
    return {
      ...branch,
      children,
      sizes: contentSize > 0 ? equalSizes(children.length, contentSize) : children.map(() => 0),
    };
  }

  const half = Math.floor(referenceSize / 2);
  sizes[index] = referenceSize - half;
  sizes.splice(insertAt, 0, half);
  return { ...branch, children, sizes };
}

/** 在 referenceId 分组的 direction 方向插入新分组（Grid.addView + Sizing.Auto） */
export function addLeaf(
  root: GridNode | null,
  referenceId: string,
  direction: GroupDirection,
  leafId: string,
): GridNode {
  if (!root) return createLeaf(leafId);

  if (root.type === "leaf") {
    return {
      type: "branch",
      id: newBranchId(),
      orientation: isHorizontal(direction) ? "horizontal" : "vertical",
      children: isAfter(direction)
        ? [root, createLeaf(leafId)]
        : [createLeaf(leafId), root],
      sizes: [0, 0],
    };
  }

  return insertIntoBranch(root, referenceId, direction, leafId);
}

function removeFromBranch(
  branch: GridBranchNode,
  leafId: string,
): GridNode {
  const index = branch.children.findIndex((child) =>
    child.type === "leaf"
      ? child.id === leafId
      : containsLeaf(child, leafId),
  );
  if (index < 0) return branch;

  const child = branch.children[index];
  const children = [...branch.children];
  const sizes = [...branch.sizes];

  if (child.type === "branch") {
    const updated = removeFromBranch(child, leafId);
    children[index] = updated;
    return { ...branch, children, sizes };
  }

  const wasDistributed = isDistributed(branch.sizes);
  const removedSize = sizes[index] ?? 0;
  children.splice(index, 1);
  sizes.splice(index, 1);

  if (children.length === 0) return branch;
  if (children.length === 1) return children[0];

  if (wasDistributed) {
    const contentSize = sizes.reduce((sum, size) => sum + size, 0);
    return {
      ...branch,
      children,
      sizes: contentSize > 0 ? equalSizes(children.length, contentSize) : children.map(() => 0),
    };
  }

  // Sizing.Auto 的非等分分支：相邻分组吸收被移除的尺寸
  const absorbIndex = Math.max(index - 1, 0);
  sizes[absorbIndex] = (sizes[absorbIndex] ?? 0) + removedSize;
  return { ...branch, children, sizes };
}

/** 移除分组；仅剩一个分组时保持原样（VS Code 不允许关闭最后一个根分组） */
export function removeLeaf(root: GridNode | null, leafId: string): GridNode | null {
  if (!root) return null;
  // 只剩一个分组时拒绝删除（VS Code editorPart.removeGroup 同款约束）
  if (root.type === "leaf") return root;
  if (countLeaves(root) <= 1) return root;

  const next = removeFromBranch(root, leafId);
  if (next.type === "branch" && countLeaves(next) === 1) {
    const only = collectLeafIds(next)[0];
    return only ? createLeaf(only) : next;
  }
  return next;
}

/* ---------- 整组搬家（VS Code Grid.moveView）：拖分组改变位置 ---------- */

interface LeafSlot {
  /** 所属分支 id；根节点本身就是叶子时为 null */
  parentId: string | null;
  index: number;
}

function findLeafSlot(node: GridNode, leafId: string): LeafSlot | null {
  if (node.type === "leaf") {
    return node.id === leafId ? { parentId: null, index: 0 } : null;
  }
  const direct = node.children.findIndex(
    (child) => child.type === "leaf" && child.id === leafId,
  );
  if (direct >= 0) return { parentId: node.id, index: direct };
  for (const child of node.children) {
    if (child.type === "branch") {
      const found = findLeafSlot(child, leafId);
      if (found) return found;
    }
  }
  return null;
}

function findBranch(node: GridNode, branchId: string): GridBranchNode | null {
  if (node.type === "leaf") return null;
  if (node.id === branchId) return node;
  for (const child of node.children) {
    const found = findBranch(child, branchId);
    if (found) return found;
  }
  return null;
}

function replaceBranch(
  node: GridNode,
  branchId: string,
  next: GridBranchNode,
): GridNode {
  if (node.type === "leaf") return node;
  if (node.id === branchId) return next;
  return {
    ...node,
    children: node.children.map((child) =>
      replaceBranch(child, branchId, next),
    ),
  };
}

/**
 * 把整组 `sourceId` 搬到 `targetId` 的 `direction` 方向。
 *
 * 对齐 `Grid.moveView(view, sizing, referenceView, direction)`：
 * - 同一父分支、且方向与父分支同轴 —— 只重排索引，尺寸随分组一起移动
 *   （`BranchNode.moveChild`，`from < to` 时目标下标要先减一）；
 * - 其余情况（跨分支 / 跨轴）——先移除再按参考分组插入（`removeView` + `addView`），
 *   插入时由 addLeaf 负责包新分支，于是跨轴拖拽会形成 2D 网格。
 *
 * 只改网格结构，标签与分组对象原样保留，终端会话不受影响。
 */
export function moveLeaf(
  root: GridNode | null,
  sourceId: string,
  targetId: string,
  direction: GroupDirection,
): GridNode | null {
  if (!root || sourceId === targetId) return root;
  if (!containsLeaf(root, sourceId) || !containsLeaf(root, targetId)) return root;

  const source = findLeafSlot(root, sourceId);
  const target = findLeafSlot(root, targetId);
  if (!source || !target) return root;

  if (source.parentId && source.parentId === target.parentId) {
    const branch = findBranch(root, source.parentId);
    // getRelativeLocation：方向与所在轴不同轴时目标在“更深一层”，走插入分支
    const sameAxis =
      branch?.orientation === (isHorizontal(direction) ? "horizontal" : "vertical");
    if (branch && sameAxis) {
      const raw = isAfter(direction) ? target.index + 1 : target.index;
      const dest = source.index < raw ? raw - 1 : raw;
      if (dest === source.index) return root;

      const children = [...branch.children];
      const sizes =
        branch.sizes.length === children.length
          ? [...branch.sizes]
          : children.map(() => 0);
      const [child] = children.splice(source.index, 1);
      const [size] = sizes.splice(source.index, 1);
      children.splice(dest, 0, child);
      sizes.splice(dest, 0, size);
      return replaceBranch(root, branch.id, { ...branch, children, sizes });
    }
  }

  const pruned = removeLeaf(root, sourceId);
  if (!pruned) return root;
  return addLeaf(pruned, targetId, direction, sourceId);
}

export function updateBranchSizes(
  root: GridNode | null,
  branchId: string,
  sizes: number[],
): GridNode | null {
  if (!root) return root;
  if (root.type === "leaf") return root;
  if (root.id === branchId) return { ...root, sizes };

  const children = root.children.map((child) =>
    updateBranchSizes(child, branchId, sizes),
  );
  return { ...root, children: children as GridNode[] };
}
