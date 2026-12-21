import type { GroupDirection } from "../../types/terminal";

export type DropZone = "center" | "left" | "right" | "top" | "bottom";

export interface PaneRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 边缘吸附带：分组很小时保底 40px，避免窄分组里全是"边缘" */
function edgeBand(size: number): number {
  return Math.max(40, Math.min(120, size * 0.25));
}

/**
 * 拖拽落点判定（对齐 VS Code editorDropTarget 的"边缘拆分 / 中心合并"，
 * 但把 8 个扇区折叠回 4 个方向：角落按归一化距离取更近的一条边）。
 *
 * - 指针同时越过横向与纵向吸附带（左下角 / 右上角等）→ 比较 dx/width 与 dy/height，
 *   取更靠近的那条边；所以"左下角"会吸附到左侧或底部，与 VS Code 的 5 区一致，
 *   不会出现无法用二叉分组表达的"四分之一分屏"。
 * - 中心 50% 区域 → center（移动标签 / 合并分组）。
 */
export function resolveDropZone(
  rect: PaneRect,
  clientX: number,
  clientY: number,
): DropZone {
  if (rect.width <= 0 || rect.height <= 0) return "center";

  const x = clientX - rect.left;
  const y = clientY - rect.top;
  const bandX = edgeBand(rect.width);
  const bandY = edgeBand(rect.height);

  const nearLeft = x < bandX;
  const nearRight = x > rect.width - bandX;
  const nearTop = y < bandY;
  const nearBottom = y > rect.height - bandY;

  const horizontal = nearLeft || nearRight;
  const vertical = nearTop || nearBottom;

  if (horizontal && vertical) {
    const dx = nearLeft ? x : rect.width - x;
    const dy = nearTop ? y : rect.height - y;
    const nx = dx / rect.width;
    const ny = dy / rect.height;
    if (nx <= ny) return nearLeft ? "left" : "right";
    return nearTop ? "top" : "bottom";
  }

  if (horizontal) return nearLeft ? "left" : "right";
  if (vertical) return nearTop ? "top" : "bottom";
  return "center";
}

/** 吸附方向 → 分组方向（center 不产生新分组） */
export function zoneToDirection(zone: DropZone): GroupDirection | null {
  switch (zone) {
    case "left":
      return "left";
    case "right":
      return "right";
    case "top":
      return "up";
    case "bottom":
      return "down";
    default:
      return null;
  }
}

/** overlay 几何（百分比），center 覆盖整块 */
export function zoneOverlayStyle(zone: DropZone): {
  left: string;
  top: string;
  width: string;
  height: string;
} {
  switch (zone) {
    case "left":
      return { left: "0%", top: "0%", width: "50%", height: "100%" };
    case "right":
      return { left: "50%", top: "0%", width: "50%", height: "100%" };
    case "top":
      return { left: "0%", top: "0%", width: "100%", height: "50%" };
    case "bottom":
      return { left: "0%", top: "50%", width: "100%", height: "50%" };
    default:
      return { left: "0%", top: "0%", width: "100%", height: "100%" };
  }
}

export function zoneLabel(zone: DropZone): string {
  switch (zone) {
    case "left":
      return "在左侧分屏";
    case "right":
      return "在右侧分屏";
    case "top":
      return "在上方分屏";
    case "bottom":
      return "在下方分屏";
    default:
      return "移动到该分组";
  }
}

export const DRAG_THRESHOLD_PX = 4;
