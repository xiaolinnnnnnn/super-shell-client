import { memo, useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";

import type {
  GridBranchNode,
  GridNode,
  TerminalPane,
  TerminalTab,
} from "../../types/terminal";
import { useElementSize } from "../../hooks/useElementSize";
import { useServerStore } from "../../stores/serverStore";
import { useTerminalStore } from "../../stores/terminalStore";
import { useUiStore } from "../../stores/uiStore";
import { connectToServer } from "../../utils/session";
import { cn } from "../../utils/cn";
import {
  axisItems,
  distributeBranchSizes,
  layoutBranch,
} from "../../utils/editorGrid";
import { resizeAxis, sashState, type AxisItem } from "../../utils/splitLayout";
import { Button } from "../ui";
import { PaneDragProvider } from "./paneDrag";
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
        <Icon name="loading" className="is-spinning" aria-hidden />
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
        <Icon name="error" className="xl-tab-state__icon--error" aria-hidden />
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
      <Icon name="circle-slash" aria-hidden />
      <p className="xl-tab-state__title">连接已断开</p>
      <p className="xl-tab-state__desc">
        {tab.errorMessage ?? "该终端已断开，可关闭标签或重新连接。"}
      </p>
      <div className="xl-tab-state__actions">
        {server && (
          <Button
            icon="debug-restart"
            onClick={() => {
              /* 先收掉这个已断开的标签，再重建，避免留下一个死标签 */
              void closeTab(tab.id).then(() => connectToServer(server));
            }}
          >
            重新连接
          </Button>
        )}
        <Button onClick={() => void closeTab(tab.id)}>关闭标签</Button>
      </div>
    </div>
  );
}

/**
 * 一个编辑器分组：标签条 + 终端堆叠。
 *
 * 分屏拖拽已抽到 `paneDrag.tsx`（Pointer Events + 9 区吸附判定），
 * 这里只负责渲染与查找条；拖拽的视觉反馈由 Provider 统一挂在 body 上，
 * 因此跨分组、跨窗口层级都不会被 overflow 裁掉。
 */
function PaneGroup({ pane }: { pane: TerminalPane }) {
  const tabs = useTerminalStore((state) => state.tabs);
  const activePaneId = useTerminalStore((state) => state.activePaneId);
  const setActivePane = useTerminalStore((state) => state.setActivePane);
  const setActiveTab = useTerminalStore((state) => state.setActiveTab);
  const [searchOpen, setSearchOpen] = useState(false);

  const active = pane.id === activePaneId;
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
      data-pane-id={pane.id}
    >
      <TerminalTabs pane={pane} tabs={tabs} />

      <div className="xl-pane__body">
        {paneTabs.length === 0 ? (
          <div className="xl-pane__empty">空分组</div>
        ) : (
          paneTabs.map((tab) => {
            const isActive = tab.id === pane.activeTabId;
            return (
              <div
                key={tab.id}
                className={cn("xl-pane__view", isActive && "is-active")}
                aria-hidden={!isActive}
              >
                {tab.status === "ready" ? (
                  <TerminalView tabId={tab.id} active={isActive && active} />
                ) : (
                  <TabPlaceholder tab={tab} />
                )}
              </div>
            );
          })
        )}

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

interface GridSashProps {
  orientation: "vertical" | "horizontal";
  /** 轴上的视图（起拖动时有快照，这里的只用于算极限光标） */
  items: AxisItem[];
  index: number;
  label: string;
  onStart: () => void;
  onDrag: (delta: number) => void;
  onReset: () => void;
}

/** 分屏 sash：4px 透明热区 + 1px 可见分隔线（VS Code 同款），拖到最小尺寸即停 */
function GridSash({
  orientation,
  items,
  index,
  label,
  onStart,
  onDrag,
  onReset,
}: GridSashProps) {
  const [dragging, setDragging] = useState(false);
  const startRef = useRef(0);
  const dragRef = useRef(onDrag);
  dragRef.current = onDrag;
  const state = sashState(items, index);

  useEffect(() => {
    if (!dragging) return;

    const onMove = (event: PointerEvent) => {
      const delta =
        orientation === "vertical"
          ? event.clientX - startRef.current
          : event.clientY - startRef.current;
      dragRef.current(delta);
    };
    const finish = () => setDragging(false);

    document.body.classList.add(
      orientation === "vertical" ? "xl-is-resizing" : "xl-is-resizing-v",
    );
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish, { once: true });
    window.addEventListener("pointercancel", finish, { once: true });
    return () => {
      document.body.classList.remove("xl-is-resizing", "xl-is-resizing-v");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [dragging, orientation]);

  return (
    <div
      role="separator"
      aria-label={label}
      aria-orientation={orientation}
      tabIndex={0}
      aria-disabled={state === "disabled"}
      className={cn(
        "xl-grid__sash",
        orientation === "vertical" ? "xl-grid__sash--col" : "xl-grid__sash--row",
        dragging && "is-dragging",
        state !== "enabled" && `is-${state}`,
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        startRef.current =
          orientation === "vertical" ? event.clientX : event.clientY;
        onStart();
        setDragging(true);
      }}
      onDoubleClick={onReset}
    />
  );
}

function GridBranchView({
  node,
  width,
  height,
}: {
  node: GridBranchNode;
  width: number;
  height: number;
}) {
  const setBranchSizes = useTerminalStore((state) => state.setBranchSizes);
  const horizontal = node.orientation === "horizontal";
  const length = horizontal ? width : height;
  const sizes = layoutBranch(node, length);
  const items = axisItems(node, sizes);
  /** sash 起拖时冻结轴上视图（SplitView.onSashStart 的快照），拖拽按累计 delta 计算 */
  const dragRef = useRef<{ index: number; items: AxisItem[] } | null>(null);

  return (
    <div
      className={cn(
        "xl-grid",
        horizontal ? "xl-grid--row" : "xl-grid--column",
      )}
      data-orientation={node.orientation}
    >
      {node.children.map((child, index) => {
        const size = sizes[index] ?? 0;
        return (
          <div
            key={child.id}
            className="xl-grid__slot"
            style={horizontal ? { width: size } : { height: size }}
          >
            <GridTree
              node={child}
              width={horizontal ? size : width}
              height={horizontal ? height : size}
            />
            {index < node.children.length - 1 && (
              <GridSash
                orientation={horizontal ? "vertical" : "horizontal"}
                items={items}
                index={index}
                label={horizontal ? "调整左右分屏宽度" : "调整上下分屏高度"}
                onStart={() => {
                  dragRef.current = { index, items };
                }}
                onDrag={(delta) => {
                  const drag = dragRef.current;
                  if (!drag) return;
                  const { sizes: next } = resizeAxis(
                    drag.items,
                    drag.index,
                    delta,
                  );
                  setBranchSizes(node.id, next);
                }}
                onReset={() =>
                  setBranchSizes(node.id, distributeBranchSizes(node, length))
                }
              />
            )}
          </div>
        );
      })}
    </div>
  );
}

/** 叶子节点按 id 订阅，避免网格重排时整棵树重渲染 */
function PaneGroupById({ paneId }: { paneId: string }) {
  const pane = useTerminalStore((state) =>
    state.panes.find((item) => item.id === paneId),
  );
  if (!pane) return null;
  return <PaneGroup pane={pane} />;
}

/**
 * 终端工作区。宽度靠 flex 自动缩放，不需要任何 props：memo 之后拖拽侧栏/AI 栏
 * 分界线时不会重建整个分屏树（xterm 实例都在里层）。
 */
export const Workspace = memo(function Workspace() {
  const tabs = useTerminalStore((state) => state.tabs);
  const grid = useTerminalStore((state) => state.grid);
  const startCreate = useServerStore((state) => state.startCreate);
  const setSidebarVisible = useUiStore((state) => state.setSidebarVisible);
  const { ref, width, height } = useElementSize<HTMLElement>();

  // 根节点常驻同一个 <section>：空态与网格态共用它，量尺 ref 才不会被换掉
  return (
    <section className="xl-workspace" aria-label="终端工作区" ref={ref}>
      {tabs.length === 0 ? (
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
      ) : grid && width > 0 ? (
        <PaneDragProvider>
          <GridTree node={grid} width={width} height={height} />
        </PaneDragProvider>
      ) : null}
    </section>
  );
});

function GridTree({
  node,
  width,
  height,
}: {
  node: GridNode;
  width: number;
  height: number;
}) {
  if (node.type === "leaf") return <PaneGroupById paneId={node.id} />;
  return <GridBranchView node={node} width={width} height={height} />;
}
