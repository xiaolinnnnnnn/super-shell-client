import { useEffect, useRef, useState } from "react";
import type { TerminalPane, TerminalTab } from "../../types/terminal";
import { useServerStore } from "../../stores/serverStore";
import { useTerminalStore } from "../../stores/terminalStore";
import { useUiStore } from "../../stores/uiStore";
import { toast } from "../../stores/toastStore";
import { cn } from "../../utils/cn";
import { IconButton, Menu, type MenuEntry } from "../ui";
import { TerminalToolbar } from "./TerminalToolbar";

interface TerminalTabsProps {
  pane: TerminalPane;
  tabs: TerminalTab[];
  searchOpen: boolean;
  onToggleSearch: () => void;
}

export function TerminalTabs({
  pane,
  tabs,
  searchOpen,
  onToggleSearch,
}: TerminalTabsProps) {
  const servers = useServerStore((state) => state.servers);
  const openTab = useTerminalStore((state) => state.openTab);
  const closeTab = useTerminalStore((state) => state.closeTab);
  const setActiveTab = useTerminalStore((state) => state.setActiveTab);
  const setActivePane = useTerminalStore((state) => state.setActivePane);
  const reorderTab = useTerminalStore((state) => state.reorderTab);
  const renameTab = useTerminalStore((state) => state.renameTab);
  const closeOtherTabs = useTerminalStore((state) => state.closeOtherTabs);
  const closeTabsToRight = useTerminalStore((state) => state.closeTabsToRight);
  const closeTabsToLeft = useTerminalStore((state) => state.closeTabsToLeft);
  const closeTabsInPane = useTerminalStore((state) => state.closeTabsInPane);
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

  const openMenu = (event: { currentTarget: HTMLElement }, tabId: string) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setMenu({
      x: Math.max(8, rect.left),
      y: rect.bottom + 4,
      anchor: event.currentTarget,
      tabId,
    });
  };

  /** Tabby 的会话级菜单提供 Disconnect / Reconnect；SSH 场景下即“断开当前会话 / 重建一条连接” */
  const reconnect = async (tab: TerminalTab) => {
    const server = servers.find((item) => item.id === tab.serverId);
    if (!server) {
      toast.error("无法重新连接", "找不到该标签对应的服务器配置");
      return;
    }
    await closeTab(tab.id);
    await openTab(server, { paneId: pane.id, forceNew: true });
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
              .then(() => toast.success("已复制标签标题"))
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
              .then(() => toast.success("已复制 SSH 地址", address))
              .catch(() =>
                toast.error("复制失败", "当前环境不允许访问剪贴板"),
              );
          },
        },
        { type: "separator", id: "sep-new" },
        {
          type: "item",
          id: "new-tab",
          label: "新建终端",
          icon: "add",
          shortcut: "Ctrl+T",
          onSelect: () => {
            if (!menuServer) {
              toast.info("请先连接一台服务器");
              return;
            }
            void openTab(menuServer, { paneId: pane.id, forceNew: true });
          },
        },
        { type: "separator", id: "sep-session" },
        {
          // Tabby: Reconnect —— 先关掉旧会话再按同一份服务器配置重开
          type: "item",
          id: "reconnect",
          label: "重新连接",
          icon: "debug-restart",
          disabled: !menuServer,
          onSelect: () => void reconnect(menuTab),
        },
        {
          // Tabby: Disconnect —— 与关闭同义，但语义上强调“主动断开会话”
          type: "item",
          id: "disconnect",
          label: "断开连接",
          icon: "debug-disconnect",
          onSelect: () => close(menuTab),
        },
      ]
      : [];

  return (
    <div className="xl-tabs">
      <div
        className="xl-tabs__list"
        role="tablist"
        aria-label="终端标签"
        ref={listRef}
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
        {paneTabs.map((tab, index) => {
          const active = tab.id === pane.activeTabId;
          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={active}
              tabIndex={active ? 0 : -1}
              draggable
              className={cn("xl-tab", active && "is-active")}
              onDragStart={(event) => {
                event.dataTransfer.setData("text/xl-tab", tab.id);
                event.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(event) => {
                if (event.dataTransfer.types.includes("text/xl-tab")) {
                  event.preventDefault();
                }
              }}
              onDrop={(event) => {
                const dragged = event.dataTransfer.getData("text/xl-tab");
                if (dragged) reorderTab(dragged, index);
                event.preventDefault();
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
              <i
                className={cn(
                  "codicon xl-tab__icon",
                  tab.status === "connecting" && "codicon-loading is-spinning",
                  tab.status === "error" && "codicon-error",
                  tab.status === "ready" && "codicon-terminal",
                  tab.status === "closed" && "codicon-circle-slash",
                )}
                aria-hidden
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
                <i className="codicon codicon-close" aria-hidden />
              </button>
            </div>
          );
        })}
      </div>

      <div className="xl-tabs__actions">
        <TerminalToolbar
          tabId={pane.activeTabId ?? ""}
          searchOpen={searchOpen}
          onToggleSearch={onToggleSearch}
        />
        <IconButton icon="add" label="新建终端" shortcut="Ctrl+T" onClick={newTab} />
        <IconButton
          icon="ellipsis"
          label="标签操作"
          onClick={(event) => {
            if (!pane.activeTabId) return;
            openMenu(event, pane.activeTabId);
          }}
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
    </div>
  );
}
