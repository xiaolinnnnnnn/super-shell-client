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

export type PaneDirection = "single" | "row" | "column";

export interface TerminalPane {
  id: string;
  tabIds: string[];
  activeTabId: string | null;
}
