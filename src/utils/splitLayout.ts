/**
 * VS Code SplitView 布局算法的等价实现。
 *
 * 逐条移植自 vendor/vscode/src/vs/base/browser/ui/splitview/splitview.ts：
 * - `resize()`：sash 拖拽时把 delta 施加到两侧视图，逐项 clamp 到最小/最大尺寸，
 *   放不下的部分级联给下一个视图；拖到极限（所有邻居都到最小尺寸）sash 就停住。
 * - `distributeEmptySpace()`：容器尺寸变化时，空余空间按 LayoutPriority 分配——
 *   High 先吃、Low 最后（缩小时 High 先让、Low 最后让）。
 * - `layout(size)`：非 proportionalLayout 模式下等价于
 *   `resize(lastIndex, size - contentSize)` + `distributeEmptySpace()`。
 *
 * 工作台三区与编辑器分组网格共用这一套数学，保证“挤压顺序 / 最小尺寸 / 拖到极限即停”
 * 与 VS Code 完全一致。sash 以 absolute overlay 定位，不占布局尺寸。
 */
import { clamp } from "./format";

export type LayoutPriority = "low" | "normal" | "high";

export interface AxisItem {
  size: number;
  min: number;
  max: number;
  priority?: LayoutPriority;
}

export interface AxisResizeResult {
  sizes: number[];
  /** 实际生效的位移（被最小/最大尺寸夹逼后的值） */
  delta: number;
}

/** VS Code `range(from, to)`：支持反向区间（sash 左侧视图需要倒序处理） */
export function range(from: number, to: number): number[] {
  const result: number[] = [];
  if (from <= to) {
    for (let i = from; i < to; i++) result.push(i);
  } else {
    for (let i = from; i > to; i--) result.push(i);
  }
  return result;
}

export function pushToStart<T>(arr: T[], value: T): void {
  const index = arr.indexOf(value);
  if (index > -1) {
    arr.splice(index, 1);
    arr.unshift(value);
  }
}

export function pushToEnd<T>(arr: T[], value: T): void {
  const index = arr.indexOf(value);
  if (index > -1) {
    arr.splice(index, 1);
    arr.push(value);
  }
}

export function clampSize(value: number, min: number, max: number): number {
  // 与 utils/format.ts 同一条 clamp，避免两处各写一份夹逼实现
  return clamp(value, min, max);
}

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/**
 * SplitView.resize()：把 `delta` 推给 sash(index) 两侧的视图。
 * 顺序即优先级——High 提到最前（先被处理），Low 推到末尾（最后被处理）。
 */
export function resizeAxis(
  items: AxisItem[],
  index: number,
  delta: number,
  lowPriorityIndexes?: number[],
  highPriorityIndexes?: number[],
): AxisResizeResult {
  if (index < 0 || index >= items.length) {
    return { sizes: items.map((item) => item.size), delta: 0 };
  }

  const sizes = items.map((item) => item.size);
  const upIndexes = range(index, -1);
  const downIndexes = range(index + 1, items.length);

  if (highPriorityIndexes) {
    for (const itemIndex of highPriorityIndexes) {
      pushToStart(upIndexes, itemIndex);
      pushToStart(downIndexes, itemIndex);
    }
  }
  if (lowPriorityIndexes) {
    for (const itemIndex of lowPriorityIndexes) {
      pushToEnd(upIndexes, itemIndex);
      pushToEnd(downIndexes, itemIndex);
    }
  }

  const minDeltaUp = upIndexes.reduce(
    (result, i) => result + (items[i].min - sizes[i]),
    0,
  );
  const maxDeltaUp = upIndexes.reduce(
    (result, i) => result + (items[i].max - sizes[i]),
    0,
  );
  const maxDeltaDown =
    downIndexes.length === 0
      ? Number.POSITIVE_INFINITY
      : downIndexes.reduce((result, i) => result + (sizes[i] - items[i].min), 0);
  const minDeltaDown =
    downIndexes.length === 0
      ? Number.NEGATIVE_INFINITY
      : downIndexes.reduce((result, i) => result + (sizes[i] - items[i].max), 0);

  const applied = clampSize(
    delta,
    Math.max(minDeltaUp, minDeltaDown),
    Math.min(maxDeltaDown, maxDeltaUp),
  );

  const next = [...sizes];

  for (let i = 0, deltaUp = applied; i < upIndexes.length; i++) {
    const item = items[upIndexes[i]];
    const size = clampSize(sizes[upIndexes[i]] + deltaUp, item.min, item.max);
    const viewDelta = size - sizes[upIndexes[i]];
    deltaUp -= viewDelta;
    next[upIndexes[i]] = size;
  }

  for (let i = 0, deltaDown = applied; i < downIndexes.length; i++) {
    const item = items[downIndexes[i]];
    const size = clampSize(sizes[downIndexes[i]] - deltaDown, item.min, item.max);
    const viewDelta = size - sizes[downIndexes[i]];
    deltaDown += viewDelta;
    next[downIndexes[i]] = size;
  }

  return { sizes: next, delta: applied };
}

/** SplitView.distributeEmptySpace()：把剩余空间按优先级发出去 */
export function distributeEmptySpace(
  items: AxisItem[],
  total: number,
  sizes: number[],
): number[] {
  let emptyDelta = total - sum(sizes);

  const indexes = range(sizes.length - 1, -1);
  const lowPriorityIndexes = indexes.filter(
    (i) => items[i].priority === "low",
  );
  const highPriorityIndexes = indexes.filter(
    (i) => items[i].priority === "high",
  );

  for (const index of highPriorityIndexes) pushToStart(indexes, index);
  for (const index of lowPriorityIndexes) pushToEnd(indexes, index);

  const next = [...sizes];
  for (let i = 0; emptyDelta !== 0 && i < indexes.length; i++) {
    const itemIndex = indexes[i];
    const item = items[itemIndex];
    const size = clampSize(next[itemIndex] + emptyDelta, item.min, item.max);
    const viewDelta = size - next[itemIndex];
    emptyDelta -= viewDelta;
    next[itemIndex] = size;
  }

  return next;
}

/** SplitView.layout()：把 `total` 分配给整条轴上的视图 */
export function layoutAxis(items: AxisItem[], total: number): number[] {
  if (items.length === 0) return [];

  const normalized = items.map((item) => ({
    ...item,
    size: clampSize(item.size, item.min, item.max),
  }));

  const forward = range(0, normalized.length);
  const lowPriorityIndexes = forward.filter(
    (i) => normalized[i].priority === "low",
  );
  const highPriorityIndexes = forward.filter(
    (i) => normalized[i].priority === "high",
  );

  const contentSize = sum(normalized.map((item) => item.size));
  // SplitView.layout()：previousSize = max(size, contentSize)，
  // 因此“变大”全部交给 distributeEmptySpace（按优先级），只有“变小”才走 resize。
  const previousSize = Math.max(total, contentSize);
  const { sizes } = resizeAxis(
    normalized,
    normalized.length - 1,
    total - previousSize,
    lowPriorityIndexes,
    highPriorityIndexes,
  );

  return distributeEmptySpace(normalized, total, sizes);
}

/**
 * Sash 状态（VS Code SashState）：决定光标形状与是否可拖拽。
 * - enabled：两侧都能动 → ew-resize / ns-resize
 * - minimum：左侧视图已到最小尺寸，只能往右/下推 → e-resize / s-resize
 * - maximum：右侧视图已到最小尺寸，只能往左/上推 → w-resize / n-resize
 * - disabled：两侧都动不了 → 不可交互
 */
export type SashState = "enabled" | "minimum" | "maximum" | "disabled";

/** 亚像素容差：尺寸是浮点数，到最小尺寸时允许 0.5px 的累计误差 */
const SASH_EPSILON = 0.5;

/**
 * SplitView.updateSashEnablement() 的等价实现（edgeSnapping 未启用时的分支）。
 * 前缀 OR 判断“sash 左侧某一项还能收缩 / 扩张”，后缀 OR 判断右侧，
 * 任一侧动不了就给出对应的极限光标。
 */
export function sashState(items: AxisItem[], index: number): SashState {
  const count = items.length;
  if (index < 0 || index >= count - 1) return "enabled";

  const collapsesDown: boolean[] = new Array<boolean>(count);
  const expandsDown: boolean[] = new Array<boolean>(count);
  let collapse = false;
  let expand = false;
  for (let i = 0; i < count; i += 1) {
    collapse = items[i].size - items[i].min > SASH_EPSILON || collapse;
    expand = items[i].max - items[i].size > SASH_EPSILON || expand;
    collapsesDown[i] = collapse;
    expandsDown[i] = expand;
  }

  const collapsesUp: boolean[] = new Array<boolean>(count);
  const expandsUp: boolean[] = new Array<boolean>(count);
  collapse = false;
  expand = false;
  for (let i = count - 1; i >= 0; i -= 1) {
    collapse = items[i].size - items[i].min > SASH_EPSILON || collapse;
    expand = items[i].max - items[i].size > SASH_EPSILON || expand;
    collapsesUp[i] = collapse;
    expandsUp[i] = expand;
  }

  // min：不能往正方向推；max：不能往负方向推
  const atMinimum = !(collapsesDown[index] && expandsUp[index + 1]);
  const atMaximum = !(expandsDown[index] && collapsesUp[index + 1]);

  if (atMinimum && atMaximum) return "disabled";
  if (atMinimum) return "minimum";
  if (atMaximum) return "maximum";
  return "enabled";
}

/** SplitView.distributeViewSizes()：所有可伸缩视图（min < max）等分 */
export function distributeAxis(items: AxisItem[], total: number): number[] {
  const flexible = items.filter((item) => item.max - item.min > 0);
  if (flexible.length === 0) return layoutAxis(items, total);

  const size = Math.floor(sum(flexible.map((item) => item.size)) / flexible.length);
  const next = items.map((item) =>
    item.max - item.min > 0 ? clampSize(size, item.min, item.max) : item.size,
  );

  return layoutAxis(
    items.map((item, index) => ({ ...item, size: next[index] })),
    total,
  );
}
