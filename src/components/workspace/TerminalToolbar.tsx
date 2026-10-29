import { useState } from "react";
import { IconButton, Menu } from "../ui";
import type { MenuEntry } from "../ui";
import { useTerminalStore } from "../../stores/terminalStore";
import { toast } from "../../stores/toastStore";
import { terminalHandles } from "./terminalRegistry";

interface TerminalToolbarProps {
  tabId: string;
  searchOpen: boolean;
  onToggleSearch: () => void;
}

export function TerminalToolbar({
  tabId,
  searchOpen,
  onToggleSearch,
}: TerminalToolbarProps) {
  const splitPane = useTerminalStore((state) => state.splitPane);
  const toggleLayout = useTerminalStore((state) => state.toggleLayout);
  const closeTab = useTerminalStore((state) => state.closeTab);
  const panes = useTerminalStore((state) => state.panes);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    /** 打开菜单的按钮：菜单锚定其下方并跟随滚动 */
    anchor: HTMLElement | null;
  } | null>(null);

  const handle = () => terminalHandles.get(tabId);

  const entries: MenuEntry[] = menu
    ? [
      {
        type: "item",
        id: "copy",
        label: "复制选中内容",
        icon: "copy",
        shortcut: "Ctrl+C",
        onSelect: () => {
          void handle()
            ?.copy()
            .then(() => toast.success("已复制终端选中内容"))
            .catch(() => toast.error("复制失败", "当前环境不允许访问剪贴板"));
        },
      },
      {
        type: "item",
        id: "paste",
        label: "粘贴",
        icon: "clippy",
        shortcut: "Ctrl+V",
        onSelect: () => {
          void handle()
            ?.paste()
            .catch(() => toast.error("粘贴失败", "当前环境不允许读取剪贴板"));
        },
      },
      {
        type: "item",
        id: "clear",
        label: "清屏",
        icon: "clear-all",
        onSelect: () => handle()?.clear(),
      },
      { type: "separator", id: "sep" },
      {
        type: "item",
        id: "layout",
        label: panes.length > 1 ? "左右 / 上下分屏切换" : "分屏",
        icon: "split-horizontal",
        onSelect: () => (panes.length > 1 ? toggleLayout() : void splitPane()),
      },
      { type: "separator", id: "sep2" },
      {
        type: "item",
        id: "disconnect",
        label: "断开连接",
        icon: "debug-disconnect",
        danger: true,
        onSelect: () => void closeTab(tabId),
      },
    ]
    : [];

  return (
    <div className="xl-terminal-toolbar">
      <IconButton
        icon="search"
        label="在终端中查找"
        shortcut="Ctrl+F"
        active={searchOpen}
        onClick={onToggleSearch}
      />
      <IconButton
        icon="split-horizontal"
        label="分屏"
        shortcut="Ctrl+Shift+5"
        onClick={() =>
          panes.length > 1 ? toggleLayout() : void splitPane()
        }
      />
      <IconButton
        icon="ellipsis"
        label="终端操作"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          setMenu({
            x: rect.right - 8,
            y: rect.bottom + 4,
            anchor: event.currentTarget,
          });
        }}
      />
      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          anchor={menu.anchor}
          entries={entries}
          ariaLabel="终端操作"
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
