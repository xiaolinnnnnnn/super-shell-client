/**
 * xterm 实例不放进 Zustand（不可序列化）。这里用模块级注册表暴露
 * 当前挂载实例的命令句柄，供标签工具栏、搜索条调用。
 */
export interface TerminalHandle {
  focus: () => void;
  clear: () => void;
  copy: () => Promise<void>;
  paste: () => Promise<void>;
  /** 右键菜单「全选」：选中整个终端可见缓冲区 */
  selectAll: () => void;
  findNext: (query: string) => boolean;
  findPrevious: (query: string) => boolean;
  fit: () => void;
}

export const terminalHandles = new Map<string, TerminalHandle>();
