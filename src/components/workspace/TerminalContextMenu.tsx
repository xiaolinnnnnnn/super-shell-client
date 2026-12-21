import { useMemo } from "react";
import { Menu, SelectAllIcon, type MenuEntry } from "../ui";
import type { TerminalTab } from "../../types/terminal";
import { getTerminal } from "../../services/terminal/registry";

interface TerminalContextMenuProps {
  x: number;
  y: number;
  tab: TerminalTab;
  onClose: () => void;
}

/**
 * 终端内容区右键菜单。
 *
 * <p>只保留「编辑终端内容」这一组：复制 / 粘贴 / 全选 / 查找 / 清屏 / 清空回滚。
 * 分屏、重连、复制会话、导出日志、关闭终端都归到**标签右键**里——那里才是
 * 「对这条会话做什么」的入口，内容区右键不该出现会话级操作。
 */
export function TerminalContextMenu({
  x,
  y,
  tab,
  onClose,
}: TerminalContextMenuProps) {
  const entries = useMemo<MenuEntry[]>(() => {
    const engine = getTerminal(tab.id);
    const run = (fn: () => void) => () => {
      fn();
      onClose();
    };

    return [
      {
        type: "item",
        id: "copy",
        label: "复制",
        icon: "copy",
        shortcut: "Ctrl+Shift+C",
        disabled: !engine?.hasSelection(),
        onSelect: run(() => void engine?.copySelection()),
      },
      {
        type: "item",
        id: "paste",
        label: "粘贴",
        icon: "clippy",
        shortcut: "Ctrl+Shift+V",
        onSelect: run(() => void engine?.paste()),
      },
      {
        type: "item",
        id: "select-all",
        label: "全选",
        /* 与输入框右键菜单共用同一个自绘图标 */
        icon: <SelectAllIcon />,
        onSelect: run(() => engine?.selectAll()),
      },
      { type: "separator", id: "sep-1" },
      {
        type: "item",
        id: "find",
        label: "查找",
        icon: "search",
        shortcut: "Ctrl+F",
        onSelect: run(() =>
          window.dispatchEvent(
            new CustomEvent("xl:terminal-find", { detail: { tabId: tab.id } }),
          ),
        ),
      },
      {
        type: "item",
        id: "clear",
        label: "清屏",
        icon: "clear-all",
        onSelect: run(() => engine?.clear()),
      },
      {
        type: "item",
        id: "clear-scrollback",
        label: "清空回滚缓冲区",
        icon: "trash",
        onSelect: run(() => engine?.clearScrollback()),
      },
    ];
  }, [tab.id, onClose]);

  return <Menu x={x} y={y} entries={entries} onClose={onClose} ariaLabel="终端操作" />;
}
