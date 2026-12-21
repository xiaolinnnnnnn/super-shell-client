/** 终端标签与分屏 */

export type TerminalTabStatus = "connecting" | "ready" | "closed" | "error";

export interface TerminalTab {
  id: string;
  serverId: string;
  title: string;
  status: TerminalTabStatus;
  /** 有前台命令执行中时关闭需要确认 */
  dirty: boolean;
  createdAt: string;
  errorMessage?: string;
}

export interface TerminalPane {
  id: string;
  tabIds: string[];
  activeTabId: string | null;
}

/** 分组方向（对齐 vendor/vscode GroupDirection） */
export type GroupDirection = "left" | "right" | "up" | "down";

export type GridOrientation = "horizontal" | "vertical";

/**
 * 编辑器分组网格树（对齐 vendor/vscode/src/vs/base/browser/ui/grid/grid.ts）：
 * 叶子是终端分组，分支是一条 SplitView 轴；尺寸是像素，sash 为 overlay 不占位。
 */
export interface GridLeafNode {
  type: "leaf";
  /** 等于 TerminalPane.id */
  id: string;
}

export interface GridBranchNode {
  type: "branch";
  id: string;
  orientation: GridOrientation;
  children: GridNode[];
  sizes: number[];
}

export type GridNode = GridLeafNode | GridBranchNode;
