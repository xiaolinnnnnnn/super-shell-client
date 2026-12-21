import {
  layoutAxis,
  resizeAxis,
  sashState,
  type AxisItem,
  type SashState,
} from "./splitLayout";

/**
 * 工作台（ActivityBar / 侧栏 / 编辑器区 / 辅助栏）的挤压规则。
 *
 * 常量全部取自 VS Code 源码：
 * - 侧栏 minimumWidth 170、maximumWidth Infinity、LayoutPriority.Low（sidebarPart.ts）；
 * - 辅助栏 minimumWidth 170、LayoutPriority.Low（auxiliaryBarPart.ts）；
 * - 编辑器区 DEFAULT_EDITOR_MIN_DIMENSIONS.width = 220、LayoutPriority.High（editorPart.ts）；
 * - 工作台网格 `proportionalLayout: false`（layout.ts），即尺寸是像素、不做等比缩放。
 *
 * 于是：窗口变窄时编辑器区先被挤压到 220，再按 Low 优先级压缩侧栏/辅助栏；
 * 窗口变宽时编辑器区先吃空余；sash 拖到“邻居全到最小”的位置就停住。
 */

export const ACTIVITYBAR_WIDTH = 52;
export const SIDEBAR_MIN_WIDTH = 170;
export const AUX_MIN_WIDTH = 170;
export const EDITOR_MIN_WIDTH = 220;

export type WorkbenchPartKey = "sidebar" | "editor" | "aux";

export interface WorkbenchConfig {
  sidebarVisible: boolean;
  auxVisible: boolean;
  sidebarWidth: number;
  auxWidth: number;
}

export interface WorkbenchMetrics {
  available: number;
  keys: WorkbenchPartKey[];
  sizes: number[];
  sidebar: number;
  editor: number;
  aux: number;
}

/** 各 part 的最小宽度（VS Code LayoutPriority 之外的尺寸常量） */
function minWidthOf(key: WorkbenchPartKey): number {
  if (key === "editor") return EDITOR_MIN_WIDTH;
  return key === "sidebar" ? SIDEBAR_MIN_WIDTH : AUX_MIN_WIDTH;
}

function buildParts(conf: WorkbenchConfig, available: number) {
  const keys: WorkbenchPartKey[] = [];
  const items: AxisItem[] = [];

  const push = (key: WorkbenchPartKey) => {
    keys.push(key);
    const isEditor = key === "editor";
    items.push({
      size: isEditor
        ? 0
        : key === "sidebar"
          ? conf.sidebarWidth
          : conf.auxWidth,
      min: minWidthOf(key),
      max: Number.POSITIVE_INFINITY,
      priority: isEditor ? "high" : "low",
    });
  };

  if (conf.sidebarVisible) push("sidebar");
  push("editor");
  if (conf.auxVisible) push("aux");

  const partsSize =
    (conf.sidebarVisible ? conf.sidebarWidth : 0) +
    (conf.auxVisible ? conf.auxWidth : 0);
  const editorItem = items[keys.indexOf("editor")];
  editorItem.size = Math.max(EDITOR_MIN_WIDTH, available - partsSize);

  return { keys, items };
}

function toMetrics(
  available: number,
  keys: WorkbenchPartKey[],
  sizes: number[],
): WorkbenchMetrics {
  const at = (key: WorkbenchPartKey) => {
    const index = keys.indexOf(key);
    return index < 0 ? 0 : sizes[index];
  };
  return {
    available,
    keys,
    sizes,
    sidebar: at("sidebar"),
    editor: at("editor"),
    aux: at("aux"),
  };
}

export function layoutWorkbench(
  totalWidth: number,
  conf: WorkbenchConfig,
): WorkbenchMetrics {
  const available = Math.max(0, Math.round(totalWidth) - ACTIVITYBAR_WIDTH);
  const { keys, items } = buildParts(conf, available);
  if (available <= 0) {
    return toMetrics(available, keys, items.map(() => 0));
  }
  return toMetrics(available, keys, layoutAxis(items, available));
}

/**
 * sash 拖拽：把 `nextWidth` 落到某个 part 上，差额由 SplitView.resize 级联给邻居。
 *
 * 起点是“当前屏上的真实尺寸”（同 VS Code 的 SplitView 状态），不是重新按期望宽度
 * 布局一次——否则邻居被挤压后会在松手瞬间弹回去。返回 null 表示该 part 当前不可见。
 */
export function resizeWorkbench(
  metrics: WorkbenchMetrics,
  part: "sidebar" | "aux",
  nextWidth: number,
): WorkbenchMetrics | null {
  const index = metrics.keys.indexOf(part);
  if (index < 0 || metrics.available <= 0) return null;

  const sashIndex = part === "aux" ? index - 1 : index;
  if (sashIndex < 0) return null;

  const items: AxisItem[] = metrics.keys.map((key, i) => ({
    size: metrics.sizes[i] ?? 0,
    min: minWidthOf(key),
    max: Number.POSITIVE_INFINITY,
    priority: key === "editor" ? "high" : "low",
  }));

  const target = Math.round(nextWidth);
  // 侧栏的 sash 在自身右缘（右拖 = delta 为正），辅助栏的 sash 在自身左缘
  // （左拖才变宽），所以 delta 是 sash 沿轴的位移，而不是宽度增量。
  const delta = part === "aux" ? items[index].size - target : target - items[index].size;

  const { sizes } = resizeAxis(items, sashIndex, delta);
  return toMetrics(metrics.available, metrics.keys, sizes);
}

/** 侧栏 / 辅助栏 sash 允许拖到的最远处（再往后就是邻居的最小尺寸） */
export function maxPartWidth(metrics: WorkbenchMetrics, part: WorkbenchPartKey): number {
  const index = metrics.keys.indexOf(part);
  if (index < 0) return 0;

  let slack = 0;
  for (let i = 0; i < metrics.keys.length; i++) {
    if (i === index) continue;
    slack += Math.max(0, metrics.sizes[i] - minWidthOf(metrics.keys[i]));
  }
  return Math.round(metrics.sizes[index] + slack);
}

/**
 * sash 光标状态（SashState）：侧栏的 sash 骑在自身右缘，取轴上下标即其本身；
 * 辅助栏的 sash 骑在自身左缘，对应“编辑器 | 辅助栏”这条缝。
 * 与 SplitView.updateSashEnablement 一致——拖到极限时光标变成单向箭头。
 */
export function workbenchSashState(
  metrics: WorkbenchMetrics,
  part: "sidebar" | "aux",
): SashState {
  const index = metrics.keys.indexOf(part);
  if (index < 0) return "enabled";
  const sashIndex = part === "aux" ? index - 1 : index;
  if (sashIndex < 0) return "enabled";

  const items: AxisItem[] = metrics.keys.map((key, i) => ({
    size: metrics.sizes[i] ?? 0,
    min: minWidthOf(key),
    max: Number.POSITIVE_INFINITY,
    priority: key === "editor" ? "high" : "low",
  }));
  return sashState(items, sashIndex);
}
