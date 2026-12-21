import { useMemo, useState } from "react";
import { useServerStore } from "../../stores/serverStore";
import { useTerminalStore } from "../../stores/terminalStore";
import { useUiStore } from "../../stores/uiStore";
import { SERVER_GROUPS } from "../../types/server";
import { Button, EmptyState, IconButton, Input, Menu } from "../ui";
import type { MenuEntry } from "../ui";
import { ServerGroupHeader } from "./ServerGroupHeader";
import { ServerListItem } from "./ServerListItem";
import { SidebarEmpty } from "./SidebarEmpty";
import { connectToServer, disconnectServer } from "../../utils/session";
import { toast } from "../../stores/toastStore";
import "./ServerList.css";

interface MenuState {
  x: number;
  y: number;
  /** 打开菜单的按钮：菜单锚定其下方并跟随滚动 */
  anchor: HTMLElement | null;
  serverId: string | null;
}

export function ServerList() {
  const servers = useServerStore((state) => state.servers);
  const loading = useServerStore((state) => state.loading);
  const loadError = useServerStore((state) => state.loadError);
  const search = useServerStore((state) => state.search);
  const setSearch = useServerStore((state) => state.setSearch);
  const selection = useServerStore((state) => state.selection);
  const select = useServerStore((state) => state.select);
  const runtimes = useServerStore((state) => state.runtimes);
  const collapsedGroups = useServerStore((state) => state.collapsedGroups);
  const toggleGroup = useServerStore((state) => state.toggleGroup);
  const load = useServerStore((state) => state.load);
  const startCreate = useServerStore((state) => state.startCreate);
  const startEdit = useServerStore((state) => state.startEdit);
  const remove = useServerStore((state) => state.remove);
  const tabs = useTerminalStore((state) => state.tabs);
  const requestConfirm = useUiStore((state) => state.requestConfirm);

  const [menu, setMenu] = useState<MenuState | null>(null);

  const filtered = useMemo(() => {
    const keyword = search.trim().toLowerCase();
    if (!keyword) return servers;
    return servers.filter((server) =>
      [server.name, server.host, server.username, server.group, server.note]
        .filter(Boolean)
        .some((field) => String(field).toLowerCase().includes(keyword)),
    );
  }, [servers, search]);

  const grouped = useMemo(
    () =>
      SERVER_GROUPS.map((group) => ({
        group,
        items: filtered.filter((server) => server.group === group),
      })).filter((section) => section.items.length > 0),
    [filtered],
  );

  const allCollapsed =
    grouped.length > 0 &&
    grouped.every((section) => collapsedGroups.includes(section.group));
  const allExpanded =
    grouped.length > 0 &&
    grouped.every((section) => !collapsedGroups.includes(section.group));

  const menuEntries = useMemo<MenuEntry[]>(() => {
    if (!menu) return [];

    if (!menu.serverId) {
      /* 列表空白处 / 标题栏「…」：只有折叠、展开、刷新三件事 */
      return [
        {
          type: "item",
          id: "collapse-all",
          label: "全部折叠",
          icon: "fold",
          disabled: allCollapsed,
          onSelect: () => {
            grouped
              .filter((section) => !collapsedGroups.includes(section.group))
              .forEach((section) => toggleGroup(section.group));
          },
        },
        {
          type: "item",
          id: "expand-all",
          label: "全部展开",
          icon: "unfold",
          disabled: allExpanded,
          onSelect: () => {
            grouped
              .filter((section) => collapsedGroups.includes(section.group))
              .forEach((section) => toggleGroup(section.group));
          },
        },
        { type: "separator", id: "sep-groups" },
        {
          type: "item",
          id: "refresh",
          label: "刷新列表",
          icon: "refresh",
          onSelect: () => void load(),
        },
      ];
    }

    const server = servers.find((item) => item.id === menu.serverId);
    if (!server) return [];
    const connected = runtimes[server.id]?.status === "connected";
    const liveTabs = tabs.filter(
      (tab) => tab.serverId === server.id && tab.status !== "closed",
    ).length;

    return [
      {
        type: "item",
        id: "connect",
        label: connected ? "断开连接" : "连接",
        icon: connected ? "debug-disconnect" : "plug",
        onSelect: () =>
          connected
            ? void disconnectServer(server.id)
            : void connectToServer(server),
      },
      /* 「重新连接」只在已连接时出现：先关掉现存会话再重建，避免复用旧通道 */
      ...(connected
        ? [
            {
              type: "item" as const,
              id: "reconnect",
              label: "重新连接",
              icon: "debug-restart",
              onSelect: () =>
                void (async () => {
                  await disconnectServer(server.id);
                  await connectToServer(server);
                })(),
            },
          ]
        : []),
      {
        type: "item",
        id: "edit",
        label: "编辑连接",
        icon: "edit",
        onSelect: () => startEdit(server.id),
      },
      {
        type: "item",
        id: "copy",
        label: "复制地址",
        icon: "copy",
        onSelect: () => {
          void navigator.clipboard
            .writeText(`${server.username}@${server.host}:${server.port}`)
            .catch(() => toast.error("复制失败", "当前环境不允许访问剪贴板"));
        },
      },
      { type: "separator", id: "sep2" },
      {
        type: "item",
        id: "delete",
        label: "删除连接",
        icon: "trash",
        danger: true,
        onSelect: () =>
          requestConfirm({
            title: liveTabs > 0 ? "断开并删除连接" : "删除连接",
            message:
              liveTabs > 0
                ? `「${server.name}」当前有 ${liveTabs} 个终端会话，删除前会先断开并关闭这些标签。该操作不可撤销。`
                : `确定删除「${server.name}」吗？该操作不可撤销。`,
            confirmLabel: liveTabs > 0 ? "断开并删除" : "删除",
            tone: "danger",
            onConfirm: () => {
              if (liveTabs > 0) {
                void disconnectServer(server.id).then(() => remove(server.id));
                return;
              }
              void remove(server.id);
            },
          }),
      },
    ];
  }, [
    allCollapsed,
    allExpanded,
    collapsedGroups,
    grouped,
    load,
    menu,
    remove,
    requestConfirm,
    runtimes,
    servers,
    startCreate,
    startEdit,
    tabs,
    toggleGroup,
  ]);

  return (
    <div className="xl-serverlist">
      <header className="xl-sidebar__header">
        <h2 className="xl-sidebar__title">服务器</h2>
        <span className="xl-sidebar__count">{servers.length}</span>
        <div className="xl-sidebar__actions">
          <IconButton
            icon="add"
            label="新建连接"
            shortcut="Ctrl+N"
            onClick={startCreate}
          />
          <IconButton
            icon="ellipsis"
            label="更多操作"
            onClick={(event) => {
              const rect = event.currentTarget.getBoundingClientRect();
              setMenu({
                x: rect.right - 8,
                y: rect.bottom + 4,
                anchor: event.currentTarget,
                serverId: null,
              });
            }}
          />
        </div>
      </header>

      <div className="xl-serverlist__search">
        <Input
          icon="search"
          value={search}
          placeholder="按名称 / 主机 / 标签搜索"
          aria-label="搜索服务器"
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && search) {
              event.stopPropagation();
              setSearch("");
            }
          }}
        />
      </div>

      <div
        className="xl-serverlist__body xl-scroll"
        onContextMenu={(event) => {
          /* 行自己处理右键；空白处（含分组标题、空状态）给列表级菜单，
           * 与 VS Code 资源管理器空白区右键、标题栏「…」共用同一组命令 */
          if ((event.target as HTMLElement).closest(".xl-server-row")) return;
          event.preventDefault();
          setMenu({
            x: event.clientX,
            y: event.clientY,
            anchor: null,
            serverId: null,
          });
        }}
      >
        {loading && (
          <div className="xl-serverlist__skeleton" aria-label="加载中">
            {[0, 1, 2, 3].map((index) => (
              <div className="xl-serverlist__skeleton-row" key={index}>
                <span className="xl-skeleton" style={{ width: 96, height: 10 }} />
                <span className="xl-skeleton" style={{ width: 148, height: 8 }} />
              </div>
            ))}
          </div>
        )}

        {!loading && loadError && (
          <EmptyState
            icon="error"
            title="加载失败"
            description={loadError}
            compact
          >
            <Button onClick={() => void load()}>重试</Button>
          </EmptyState>
        )}

        {!loading && !loadError && servers.length === 0 && (
          <SidebarEmpty onCreate={startCreate} />
        )}

        {!loading &&
          !loadError &&
          servers.length > 0 &&
          filtered.length === 0 && (
            <EmptyState
              icon="search"
              title="没有匹配的连接"
              description={`没有名称、主机或标签包含「${search.trim()}」的服务器`}
              compact
            >
              <Button size="sm" onClick={() => setSearch("")}>
                清空搜索
              </Button>
            </EmptyState>
          )}

        {!loading &&
          !loadError &&
          grouped.map((section) => {
            const collapsed = collapsedGroups.includes(section.group);
            return (
              <section key={section.group} className="xl-serverlist__group">
                <ServerGroupHeader
                  group={section.group}
                  count={section.items.length}
                  collapsed={collapsed}
                  onToggle={() => toggleGroup(section.group)}
                />
                {!collapsed &&
                  section.items.map((server) => (
                    <ServerListItem
                      key={server.id}
                      server={server}
                      runtime={runtimes[server.id]}
                      selected={selection === server.id}
                      onSelect={() => select(server.id)}
                      onConnect={() => void connectToServer(server)}
                      onEdit={() => startEdit(server.id)}
                      onContextMenu={(event) => {
                        event.preventDefault();
                        select(server.id);
                        setMenu({
                          x: event.clientX,
                          y: event.clientY,
                          anchor: null,
                          serverId: server.id,
                        });
                      }}
                      onMore={(event) => {
                        const rect = event.currentTarget.getBoundingClientRect();
                        select(server.id);
                        setMenu({
                          x: rect.right - 8,
                          y: rect.bottom + 4,
                          anchor: event.currentTarget,
                          serverId: server.id,
                        });
                      }}
                    />
                  ))}
              </section>
            );
          })}
      </div>

      <footer className="xl-serverlist__footer">
        <Button variant="primary" block icon="add" onClick={startCreate}>
          新建连接
        </Button>
      </footer>

      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          anchor={menu.anchor}
          entries={menuEntries}
          ariaLabel={menu.serverId ? "服务器操作" : "服务器列表操作"}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
