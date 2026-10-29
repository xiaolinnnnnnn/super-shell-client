/** 命令面板条目 */

export interface CommandItem {
  id: string;
  title: string;
  category: string;
  /** codicon 名称，例如 "server" */
  icon?: string;
  shortcut?: string;
  run: () => void | Promise<void>;
}
