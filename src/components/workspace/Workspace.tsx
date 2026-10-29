import { useEffect, useRef, useState } from "react";
import type { TerminalPane, TerminalTab } from "../../types/terminal";
import { useServerStore } from "../../stores/serverStore";
import { useTerminalStore } from "../../stores/terminalStore";
import { useUiStore } from "../../stores/uiStore";
import { connectToServer } from "../../utils/session";
import { clamp } from "../../utils/format";
import { cn } from "../../utils/cn";
import { Button } from "../ui";
import { TerminalPane as TerminalView } from "./TerminalPane";
import { TerminalSearch } from "./TerminalSearch";
import { TerminalTabs } from "./TerminalTabs";
import { WorkspaceEmpty } from "./WorkspaceEmpty";
import "./Workspace.css";

function TabPlaceholder({ tab }: { tab: TerminalTab }) {
  const servers = useServerStore((state) => state.servers);
  const closeTab = useTerminalStore((state) => state.closeTab);
  const server = servers.find((item) => item.id === tab.serverId);

  if (tab.status === "connecting") {
    return (
      <div className="xl-tab-state">
        <i className="codicon codicon-loading is-spinning" aria-hidden />
        <p className="xl-tab-state__title">正在建立 SSH 会话…</p>
        <p className="xl-tab-state__desc">
          {server ? `${server.username}@${server.host}:${server.port}` : ""}
        </p>
      </div>
    );
  }

  if (tab.status === "error") {
    return (
      <div className="xl-tab-state">
        <i className="codicon codicon-error xl-tab-state__icon--error" aria-hidden />
        <p className="xl-tab-state__title">连接失败</p>
        <p className="xl-tab-state__desc">
          {tab.errorMessage ?? "无法建立 SSH 会话"}
        </p>
        <div className="xl-tab-state__actions">
          {server && (
            <Button icon="debug-restart" onClick={() => void connectToServer(server)}>
              重试
            </Button>
          )}
          <Button onClick={() => void closeTab(tab.id)}>关闭标签</Button>
        </div>
      </div>
    );
  }

  return (
    <div className="xl-tab-state">
      <i className="codicon codicon-circle-slash" aria-hidden />
      <p className="xl-tab-state__title">会话已关闭</p>
      <p className="xl-tab-state__desc">该终端已断开，可关闭标签或重新连接。</p>
    </div>
  );
}

function PaneGroup({ pane, active }: { pane: TerminalPane; active: boolean }) {
  const tabs = useTerminalStore((state) => state.tabs);
  const setActivePane = useTerminalStore((state) => state.setActivePane);
  const setActiveTab = useTerminalStore((state) => state.setActiveTab);
  const [searchOpen, setSearchOpen] = useState(false);

  const paneTabs = pane.tabIds
    .map((id) => tabs.find((tab) => tab.id === id))
    .filter((tab): tab is TerminalTab => Boolean(tab));

  useEffect(() => {
    if (!active) setSearchOpen(false);
  }, [active]);

  // Ctrl+F / 命令面板触发：聚焦对应 pane 并打开搜索条
  useEffect(() => {
    const onFind = (event: Event) => {
      const detail = (event as CustomEvent<{ tabId?: string }>).detail;
      if (!detail?.tabId || !pane.tabIds.includes(detail.tabId)) return;
      setActivePane(pane.id);
      if (pane.activeTabId !== detail.tabId) {
        setActiveTab(pane.id, detail.tabId);
      }
      setSearchOpen(true);
    };
    window.addEventListener("xl:terminal-find", onFind);
    return () => window.removeEventListener("xl:terminal-find", onFind);
  }, [pane.id, pane.tabIds, pane.activeTabId, setActivePane, setActiveTab]);

  return (
    <section
      className={cn("xl-pane", active && "is-active")}
      onPointerDown={() => setActivePane(pane.id)}
      aria-label="终端分屏"
    >
      <TerminalTabs
        pane={pane}
        tabs={tabs}
        searchOpen={searchOpen}
        onToggleSearch={() => setSearchOpen((open) => !open)}
      />

      <div className="xl-pane__body">
        {paneTabs.map((tab) => {
          const isActive = tab.id === pane.activeTabId;
          return (
            <div
              key={tab.id}
              className={cn("xl-pane__view", !isActive && "is-hidden")}
            >
              {tab.status === "ready" ? (
                <TerminalView tabId={tab.id} active={isActive && active} />
              ) : (
                <TabPlaceholder tab={tab} />
              )}
            </div>
          );
        })}

        {searchOpen && pane.activeTabId && (
          <TerminalSearch
            tabId={pane.activeTabId}
            onClose={() => setSearchOpen(false)}
          />
        )}
      </div>
    </section>
  );
}

export function Workspace() {
  const tabs = useTerminalStore((state) => state.tabs);
  const panes = useTerminalStore((state) => state.panes);
  const activePaneId = useTerminalStore((state) => state.activePaneId);
  const layout = useTerminalStore((state) => state.layout);
  const startCreate = useServerStore((state) => state.startCreate);
  const setSidebarVisible = useUiStore((state) => state.setSidebarVisible);
  const [ratio, setRatio] = useState(0.5);
  const [dragging, setDragging] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!dragging) return;
    document.body.classList.add("xl-is-resizing");
    return () => document.body.classList.remove("xl-is-resizing");
  }, [dragging]);

  if (tabs.length === 0) {
    return (
      <section className="xl-workspace" aria-label="终端工作区">
        <WorkspaceEmpty>
          <Button
            icon="add"
            onClick={() => {
              startCreate();
              setSidebarVisible(true);
            }}
          >
            新建连接
          </Button>
        </WorkspaceEmpty>
      </section>
    );
  }

  const split = panes.length > 1;

  return (
    <section className="xl-workspace" aria-label="终端工作区">
      <div
        ref={containerRef}
        className={cn("xl-panes", `xl-panes--${layout}`)}
      >
        {panes.map((pane, index) => (
          <div
            key={pane.id}
            className="xl-panes__slot"
            style={
              split
                ? index === 0
                  ? { flex: `${ratio} 1 0` }
                  : { flex: `${1 - ratio} 1 0` }
                : { flex: "1 1 0" }
            }
          >
            <PaneGroup pane={pane} active={pane.id === activePaneId} />
            {split && index === 0 && (
              <div
                role="separator"
                aria-label="调整分屏比例"
                aria-orientation={layout === "row" ? "vertical" : "horizontal"}
                className={cn(
                  "xl-pane-sash",
                  layout === "row" ? "xl-pane-sash--col" : "xl-pane-sash--row",
                  dragging && "is-dragging",
                )}
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  setDragging(true);
                }}
                onPointerMove={(event) => {
                  if (!dragging) return;
                  const rect = containerRef.current?.getBoundingClientRect();
                  if (!rect) return;
                  const next =
                    layout === "row"
                      ? (event.clientX - rect.left) / rect.width
                      : (event.clientY - rect.top) / rect.height;
                  setRatio(clamp(next, 0.2, 0.8));
                }}
                onPointerUp={(event) => {
                  event.currentTarget.releasePointerCapture(event.pointerId);
                  setDragging(false);
                }}
                onDoubleClick={() => setRatio(0.5)}
              />
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
