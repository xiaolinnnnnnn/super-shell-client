import { useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";

import type { TerminalPane, TerminalTab } from "../../types/terminal";
import { useServerStore } from "../../stores/serverStore";
import { useTerminalStore } from "../../stores/terminalStore";
import { useUiStore } from "../../stores/uiStore";
import { toast } from "../../stores/toastStore";
import { cn } from "../../utils/cn";
import { IconButton, Menu, TabIndicator, type MenuEntry } from "../ui";
import { usePaneDrag } from "./paneDrag";

interface TerminalTabsProps {
  pane: TerminalPane;
  tabs: TerminalTab[];
}

export function TerminalTabs({ pane, tabs }: TerminalTabsProps) {
  const servers = useServerStore((state) => state.servers);
  const openTab = useTerminalStore((state) => state.openTab);
  const closeTab = useTerminalStore((state) => state.closeTab);
  const setActiveTab = useTerminalStore((state) => state.setActiveTab);
  const setActivePane = useTerminalStore((state) => state.setActivePane);
  const renameTab = useTerminalStore((state) => state.renameTab);
  const closeOtherTabs = useTerminalStore((state) => state.closeOtherTabs);
  const closeTabsToRight = useTerminalStore((state) => state.closeTabsToRight);
  const closeTabsToLeft = useTerminalStore((state) => state.closeTabsToLeft);
  const closeTabsInPane = useTerminalStore((state) => state.closeTabsInPane);
  const paneCount = useTerminalStore((state) => state.panes.length);
  const splitEditor = useTerminalStore((state) => state.splitEditor);
  const closeGroup = useTerminalStore((state) => state.closeGroup);
  const requestConfirm = useUiStore((state) => state.requestConfirm);
  /** 标签条横向溢出时允许滚轮滚动（Tabby 标签栏同款），并用于把活动标签滚入视野 */
  const listRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(
    null,
  );
  /** 标签右键 / 「标签操作」菜单：记住锚点与目标标签 */
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    /** 打开菜单的按钮（右键菜单为 null，按指针位置定位） */
    anchor: HTMLElement | null;
    tabId: string;
  } | null>(null);
  /** 标签栏空白处右键：分组级菜单（VS Code MenuId.EditorTabsBarContext） */
  const [groupMenu, setGroupMenu] = useState<{ x: number; y: number } | null>(
    null,
  );
  const drag = usePaneDrag();

  const paneTabs = pane.tabIds
    .map((id) => tabs.find((tab) => tab.id === id))
    .filter((tab): tab is TerminalTab => Boolean(tab));

  /* Tabby 的标签栏会把新激活的标签自动滚入可见区，避免标签过多时“选中了却看不见” */
  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(".xl-tab.is-active")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [pane.activeTabId, paneTabs.length]);

  const newTab = () => {
    const active = paneTabs.find((tab) => tab.id === pane.activeTabId);
    const server = servers.find((item) => item.id === active?.serverId);
    if (!server) {
      toast.info("请先连接一台服务器");
      return;
    }
    void openTab(server, { paneId: pane.id, forceNew: true });
  };

  const close = (tab: TerminalTab) => {
    if (tab.dirty) {
      requestConfirm({
        title: "关闭终端",
        message: `「${tab.title}」中仍有命令在执行，关闭将中断进程。`,
        confirmLabel: "仍然关闭",
        tone: "danger",
        onConfirm: () => void closeTab(tab.id),
      });
      return;
    }
    void closeTab(tab.id);
  };

  /** 批量关闭：存在忙进程时合并为一次确认（VS Code “关闭 N 个编辑器”同款行为） */
  const closeMany = (
    ids: string[],
    title: string,
    run: () => Promise<void>,
  ) => {
    const busy = paneTabs.filter((tab) => ids.includes(tab.id) && tab.dirty);
    if (busy.length > 0) {
      requestConfirm({
        title,
        message: `其中 ${busy.length} 个终端仍有命令在执行，关闭将中断进程。`,
        confirmLabel: "仍然关闭",
        tone: "danger",
        onConfirm: () => void run(),
      });
      return;
    }
    void run();
  };

  /** 关闭整个分组：分组里还有忙进程时合并成一次确认（VS Code 关闭含未保存编辑器的分组同理） */
  const removeGroup = () => {
    if (paneCount <= 1) return;
    const busy = paneTabs.filter((tab) => tab.dirty).length;
    if (busy > 0) {
      requestConfirm({
        title: "关闭分组",
        message: `该分组内 ${busy} 个终端仍有命令在执行，关闭将中断进程。`,
        confirmLabel: "仍然关闭",
        tone: "danger",
        onConfirm: () => void closeGroup(pane.id),
      });
      return;
    }
    void closeGroup(pane.id);
  };

  const menuTab = menu ? paneTabs.find((tab) => tab.id === menu.tabId) : undefined;
  const menuIndex = menuTab ? pane.tabIds.indexOf(menuTab.id) : -1;
  const menuServer = menuTab
    ? servers.find((item) => item.id === menuTab.serverId)
    : undefined;
  /**
   * 菜单分组与顺序对齐 VS Code `MenuId.EditorTitleContext`
   * （vendor/vscode/src/vs/workbench/browser/parts/editor/editor.contribution.ts，
   * group `1_close` order 10/20/30/40：Close → Close Others → Close to the Right → Close All），
   * 之后才是重命名/复制类命令，且只保留 SSH 语义，不沿用文件系统的「在资源管理器中打开」等项。
   */
  const menuEntries: MenuEntry[] =
    menu && menuTab
      ? [
        {
          type: "item",
          id: "close",
          label: "关闭当前标签",
          icon: "close",
          shortcut: "Ctrl+W",
          onSelect: () => close(menuTab),
        },
        {
          type: "item",
          id: "close-others",
          label: "关闭其他标签",
          icon: "close-all",
          disabled: pane.tabIds.length < 2,
          onSelect: () =>
            closeMany(
              pane.tabIds.filter((id) => id !== menuTab.id),
              "关闭其他标签",
              () => closeOtherTabs(pane.id, menuTab.id),
            ),
        },
        {
          type: "item",
          id: "close-right",
          label: "关闭右侧标签",
          // 不给图标：chevron-right 在菜单里表示“有子菜单”，而这里是直接执行的命令
          disabled: menuIndex >= pane.tabIds.length - 1,
          onSelect: () =>
            closeMany(
              pane.tabIds.slice(menuIndex + 1),
              "关闭右侧标签",
              () => closeTabsToRight(pane.id, menuTab.id),
            ),
        },
        {
          type: "item",
          id: "close-left",
          label: "关闭左侧标签",
          disabled: menuIndex <= 0,
          onSelect: () =>
            closeMany(
              pane.tabIds.slice(0, menuIndex),
              "关闭左侧标签",
              () => closeTabsToLeft(pane.id, menuTab.id),
            ),
        },
        {
          type: "item",
          id: "close-all",
          label: "全部关闭",
          icon: "trash",
          danger: true,
          onSelect: () =>
            closeMany([...pane.tabIds], "全部关闭", () =>
              closeTabsInPane(pane.id),
            ),
        },
        { type: "separator", id: "sep-close" },
        {
          type: "item",
          id: "rename",
          label: "重命名标签",
          icon: "edit",
          shortcut: "F2",
          onSelect: () => setEditing({ id: menuTab.id, value: menuTab.title }),
        },
        {
          type: "item",
          id: "copy-title",
          label: "复制标签标题",
          icon: "copy",
          onSelect: () => {
            void navigator.clipboard
              .writeText(menuTab.title)
              .catch(() =>
                toast.error("复制失败", "当前环境不允许访问剪贴板"),
              );
          },
        },
        {
          // VS Code 在标签菜单里有「Copy Path」，SSH 场景下对应「复制 SSH 地址」
          type: "item",
          id: "copy-address",
          label: "复制 SSH 地址",
          icon: "link",
          disabled: !menuServer,
          onSelect: () => {
            if (!menuServer) return;
            const address = `${menuServer.username}@${menuServer.host}:${menuServer.port}`;
            void navigator.clipboard
              .writeText(address)
              .catch(() =>
                toast.error("复制失败", "当前环境不允许访问剪贴板"),
              );
          },
        },
        { type: "separator", id: "sep-split" },
        {
          type: "item",
          id: "split-right",
          label: "向右拆分终端",
          icon: "split-horizontal",
          shortcut: "Ctrl+Shift+5",
          onSelect: () => void splitEditor("right"),
        },
        {
          type: "item",
          id: "split-down",
          label: "向下拆分终端",
          icon: "split-vertical",
          shortcut: "Ctrl+Shift+3",
          onSelect: () => void splitEditor("down"),
        },
        { type: "separator", id: "sep-session" },
        {
          // electerm `duplicateTab`：按同一服务器新开一条会话，不影响当前会话
          type: "item",
          id: "duplicate",
          label: "复制会话",
          icon: "files",
          disabled: !menuServer,
          onSelect: () => {
            if (!menuServer) return;
            void openTab(menuServer, { paneId: pane.id, forceNew: true });
          },
        },
      ]
      : [];

  /**
   * 标签栏空白处的分组菜单。顺序取自 VS Code：
   * - `MenuId.EditorTabsBarContext` group `2_split` order 10/20/30/40（Up → Down → Left → Right）；
   * - `MenuId.EmptyEditorGroupContext` group `5_close` order 10（Close，仅多分组时可用）。
   * 分组本身没有单独的空区可右键（终端内容区已被终端菜单占用），故把 Close 合并到这里。
   */
  const groupEntries: MenuEntry[] = [
    {
      type: "item",
      id: "split-up",
      label: "向上分屏",
      icon: "layout-sidebar-top",
      onSelect: () => void splitEditor("up"),
    },
    {
      type: "item",
      id: "split-down",
      label: "向下分屏",
      icon: "split-vertical",
      shortcut: "Ctrl+Shift+3",
      onSelect: () => void splitEditor("down"),
    },
    {
      type: "item",
      id: "split-left",
      label: "向左分屏",
      icon: "layout-sidebar-left-off",
      onSelect: () => void splitEditor("left"),
    },
    {
      type: "item",
      id: "split-right",
      label: "向右分屏",
      icon: "split-horizontal",
      shortcut: "Ctrl+Shift+5",
      onSelect: () => void splitEditor("right"),
    },
    { type: "separator", id: "sep-split" },
    {
      type: "item",
      id: "close-group",
      label: "关闭分组",
      icon: "close-all",
      disabled: paneCount <= 1,
      onSelect: removeGroup,
    },
  ];

  return (
    <div
      className="xl-tabs"
      onContextMenu={(event) => {
        /* 标签自己、右侧按钮区各自处理右键；这里只管标签之间的空白 */
        const target = event.target as HTMLElement;
        if (target.closest(".xl-tab") || target.closest(".xl-tabs__actions")) {
          return;
        }
        event.preventDefault();
        setMenu(null);
        setActivePane(pane.id);
        setGroupMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      <div
        className="xl-tabs__list"
        role="tablist"
        aria-label="终端标签"
        ref={listRef}
        /* VS Code singleEditorTabsControl：只有从容器自身（标签之间的空白）起拖才搬整组；
         * 从标签起 drag 走标签拖拽。改用 Pointer Events，xterm 上方也能收到移动事件。 */
        onPointerDown={(event) => {
          if (event.target !== event.currentTarget) return;
          drag.beginGroupDrag(event, {
            paneId: pane.id,
            label:
              paneTabs.length > 1
                ? `${paneTabs.length} 个终端`
                : (paneTabs[0]?.title ?? "分组"),
          });
        }}
        onWheel={(event) => {
          /* Tabby 标签栏：滚轮在溢出时横向滚动，不拦截纵向滚动以免影响外层 */
          const el = listRef.current;
          if (!el || el.scrollWidth <= el.clientWidth) return;
          if (Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return;
          el.scrollLeft += event.deltaY;
        }}
        onDoubleClick={(event) => {
          /* 双击标签栏空白处新建终端（Tabby 同款手势） */
          if (event.target === event.currentTarget) newTab();
        }}
      >
        {paneTabs.map((tab) => {
          const active = tab.id === pane.activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              className={cn("xl-tab", active && "is-active")}
              data-tab-id={tab.id}
              onPointerDown={(event) => {
                if (event.button !== 0) return;
                drag.beginTabDrag(event, {
                  tabId: tab.id,
                  paneId: pane.id,
                  label: tab.title,
                  icon:
                    tab.status === "connecting"
                      ? "loading"
                      : tab.status === "error"
                        ? "error"
                        : "terminal",
                });
              }}
              onClick={() => {
                setActivePane(pane.id);
                setActiveTab(pane.id, tab.id);
              }}
              onDoubleClick={() =>
                setEditing({ id: tab.id, value: tab.title })
              }
              onContextMenu={(event) => {
                // 应用内菜单：阻断浏览器 / WebView2 原生右键菜单
                event.preventDefault();
                setActivePane(pane.id);
                setMenu({
                  x: event.clientX,
                  y: event.clientY,
                  anchor: null,
                  tabId: tab.id,
                });
              }}
              onAuxClick={(event) => {
                if (event.button === 1) close(tab);
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ") {
                  event.preventDefault();
                  setActiveTab(pane.id, tab.id);
                } else if (event.key === "F2") {
                  event.preventDefault();
                  setEditing({ id: tab.id, value: tab.title });
                }
              }}
            >
              <Icon
                name={
                  tab.status === "connecting"
                    ? "loading"
                    : tab.status === "error"
                      ? "error"
                      : tab.status === "ready"
                        ? "terminal"
                        : "circle-slash"
                }
                spin={tab.status === "connecting"}
                className="xl-tab__icon"
              />
              {editing?.id === tab.id ? (
                <input
                  className="xl-tab__rename"
                  value={editing.value}
                  autoFocus
                  aria-label="重命名标签"
                  onChange={(event) =>
                    setEditing({ id: tab.id, value: event.target.value })
                  }
                  onBlur={() => {
                    renameTab(tab.id, editing.value);
                    setEditing(null);
                  }}
                  onKeyDown={(event) => {
                    event.stopPropagation();
                    if (event.key === "Enter") {
                      renameTab(tab.id, editing.value);
                      setEditing(null);
                    } else if (event.key === "Escape") {
                      setEditing(null);
                    }
                  }}
                  onClick={(event) => event.stopPropagation()}
                />
              ) : (
                <span className="xl-tab__label xl-ellipsis" title={tab.title}>
                  {tab.title}
                </span>
              )}
              <button
                type="button"
                className="xl-tab__close"
                aria-label={`关闭 ${tab.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  close(tab);
                }}
              >
                <Icon name="close" aria-hidden />
              </button>
            </div>
          );
        })}
        <TabIndicator
          listRef={listRef}
          watch={`${pane.activeTabId}:${paneTabs.map((tab) => tab.id).join("|")}`}
        />
      </div>

      <div className="xl-tabs__actions">
        {/* VS Code 同款：标签栏不放重复入口。新建/关闭/重命名等全部走
         * 标签右键菜单与快捷键（Ctrl+T / Ctrl+W / F2），查找走 Ctrl+F；
         * 这里只保留不易被发现的「向右分屏」（VS Code Split Editor Right） */}
        <IconButton
          icon="split-horizontal"
          label={paneCount > 1 ? "向右分屏" : "分屏"}
          shortcut="Ctrl+Shift+5"
          onClick={() => void splitEditor("right")}
        />
      </div>

      {menu && menuTab && (
        <Menu
          x={menu.x}
          y={menu.y}
          anchor={menu.anchor}
          entries={menuEntries}
          ariaLabel="终端标签操作"
          onClose={() => setMenu(null)}
        />
      )}

      {groupMenu && (
        <Menu
          x={groupMenu.x}
          y={groupMenu.y}
          entries={groupEntries}
          ariaLabel="终端分组操作"
          onClose={() => setGroupMenu(null)}
        />
      )}
    </div>
  );
}
