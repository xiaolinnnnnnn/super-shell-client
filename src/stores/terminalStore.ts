import { create } from "zustand";
import type {
  GridNode,
  GroupDirection,
  TerminalPane,
  TerminalTab,
} from "../types/terminal";
import type { ServerProfile } from "../types/server";
import { api } from "../services/api";
import { userFacingMessage } from "../utils/userMessage";
import {
  addLeaf,
  collectLeafIds,
  countLeaves,
  createLeaf,
  moveLeaf,
  removeLeaf,
  updateBranchSizes,
} from "../utils/editorGrid";
import { toast } from "./toastStore";
import { disposeTerminal } from "../services/terminal/registry";
import { useUiStore } from "./uiStore";
/* serverStore 被 App / 侧栏 / 状态栏静态引用，这里若用动态 import 只会触发
 * Vite 的 INEFFECTIVE_DYNAMIC_IMPORT（无法单独成块），因此直接静态引入。 */
import { useServerStore } from "./serverStore";

interface OpenOptions {
  paneId?: string;
  forceNew?: boolean;
}

/** 已经就「连接已断开」提示过的标签：避免轮询反复报错时 toast 刷屏 */
const disconnectNotified = new Set<string>();

/** 自动重连次数（按标签）：只自动重试一次，避免断了又连连了又断的死循环 */
const autoReconnectAttempts = new Map<string, number>();

interface TerminalState {
  tabs: TerminalTab[];
  panes: TerminalPane[];
  activePaneId: string | null;
  /** 编辑器分组网格（VS Code Grid 的等价结构），null 表示还没有分组 */
  grid: GridNode | null;

  openTab: (
    server: ServerProfile,
    options?: OpenOptions,
  ) => Promise<TerminalTab | null>;
  closeTab: (tabId: string) => Promise<void>;
  closeAllForServer: (serverId: string) => Promise<void>;
  /** 标签右键菜单：关闭同一分屏内除目标外的其他标签 */
  closeOtherTabs: (paneId: string, tabId: string) => Promise<void>;
  /** 标签右键菜单：关闭目标标签之后的所有标签 */
  closeTabsToRight: (paneId: string, tabId: string) => Promise<void>;
  /** 标签右键菜单：关闭目标标签之前的所有标签（VS Code「Close to the Left」） */
  closeTabsToLeft: (paneId: string, tabId: string) => Promise<void>;
  /** 标签右键菜单：关闭该分屏内全部标签（VS Code「Close All」） */
  closeTabsInPane: (paneId: string) => Promise<void>;
  focusTab: (tabId: string) => void;
  setActiveTab: (paneId: string, tabId: string) => void;
  setActivePane: (paneId: string) => void;
  renameTab: (tabId: string, title: string) => void;
  reorderTab: (tabId: string, targetIndex: number) => void;
  setDirty: (tabId: string, dirty: boolean) => void;
  /**
   * 终端断开（闲置回收 / SSH 掉线）：标签置为「已断开」并提示用户。
   *
   * 设置里开了「连接意外中断后自动重连」时自动重建一次终端（只重试一次，避免死循环）。
   */
  markDisconnected: (tabId: string, reason: string) => void;
  /** VS Code Split Editor：在活动分组的方向上新建分组（默认向右） */
  splitEditor: (direction?: GroupDirection) => Promise<void>;
  /** 关闭分组（VS Code Close Editor Group），最后一个分组不会被移除 */
  closeGroup: (paneId: string) => Promise<void>;
  /**
   * 标签拖拽落点：directional 时在目标分组该方向新建分组承接标签，
   * 否则把标签移入目标分组；源分组被搬空则自动移除。
   */
  moveTab: (
    tabId: string,
    targetPaneId: string,
    direction?: GroupDirection,
  ) => void;
  /**
   * 整组搬家（VS Code EditorPart.moveGroup → Grid.moveView）：
   * 把 source 分组连同标签一起放到 target 分组的该方向，终端会话不中断。
   */
  moveGroup: (
    sourcePaneId: string,
    targetPaneId: string,
    direction: GroupDirection,
  ) => void;
  /**
   * 整组合并（VS Code mergeGroup）：
   * 把 source 分组的标签依次并到 target 分组末尾，并移除 source 分组。
   */
  mergeGroup: (sourcePaneId: string, targetPaneId: string) => void;
  /** sash 拖拽结果写回网格（像素尺寸，与 VS Code GridView 一致） */
  setBranchSizes: (branchId: string, sizes: number[]) => void;
  /** 标签落到另一个分组的标签条上：跨组移动 + 插到目标下标 */
  dropOnTab: (tabId: string, paneId: string, index: number) => void;
  /** Ctrl+PageDown / Ctrl+PageUp：在活动分组内循环切换标签 */
  cycleTab: (delta: number) => void;
}

const createPane = (tabId: string | null = null): TerminalPane => ({
  id: `pane-${crypto.randomUUID()}`,
  tabIds: tabId ? [tabId] : [],
  activeTabId: tabId,
});

const stripTab = (pane: TerminalPane, tabId: string): TerminalPane => {
  if (!pane.tabIds.includes(tabId)) return pane;
  const tabIds = pane.tabIds.filter((id) => id !== tabId);
  return {
    ...pane,
    tabIds,
    activeTabId:
      pane.activeTabId === tabId ? (tabIds[0] ?? null) : pane.activeTabId,
  };
};

export const useTerminalStore = create<TerminalState>((set, get) => ({
  tabs: [],
  panes: [],
  activePaneId: null,
  grid: null,

  openTab: async (server, options) => {
    const { forceNew = false, paneId } = options ?? {};

    if (!forceNew) {
      const existing = get().tabs.find(
        (tab) => tab.serverId === server.id && tab.status === "ready",
      );
      if (existing) {
        get().focusTab(existing.id);
        return existing;
      }
    }

    const state = get();
    let panes = state.panes;
    let grid = state.grid;
    let targetPaneId = paneId ?? state.activePaneId;

    // 目标分组不存在（首次打开 / 已被关闭）：新建分组并挂到网格上
    if (!targetPaneId || !panes.some((pane) => pane.id === targetPaneId)) {
      const pane = createPane();
      panes = [...panes, pane];
      grid = grid && countLeaves(grid) > 0 ? grid : createLeaf(pane.id);
      targetPaneId = pane.id;
    } else if (!grid) {
      grid = createLeaf(targetPaneId);
    }

    const localId = `local-${crypto.randomUUID()}`;
    const tab: TerminalTab = {
      id: localId,
      serverId: server.id,
      title: server.name,
      status: "connecting",
      dirty: false,
      createdAt: new Date().toISOString(),
    };

    set({
      tabs: [...get().tabs, tab],
      panes: panes.map((pane) =>
        pane.id === targetPaneId
          ? { ...pane, tabIds: [...pane.tabIds, localId], activeTabId: localId }
          : pane,
      ),
      grid,
      activePaneId: targetPaneId,
    });

    try {
      const { tabId } = await api.openTerminal(server.id, 120, 32);
      const ready: TerminalTab = { ...tab, id: tabId, status: "ready" };
      set({
        tabs: get().tabs.map((item) => (item.id === localId ? ready : item)),
        panes: get().panes.map((pane) => ({
          ...pane,
          tabIds: pane.tabIds.map((id) => (id === localId ? tabId : id)),
          activeTabId: pane.activeTabId === localId ? tabId : pane.activeTabId,
        })),
      });
      /* 登录后执行：与 electerm 的 runScripts / VS Code 的 shell 参数等价，
       * 只发送一次，不等待输出，避免阻塞标签变 ready。 */
      const startup = useUiStore.getState().settings.startupCommand.trim();
      if (startup) {
        void api.writeTerminal(tabId, startup + "\u000d");
      }
      return ready;
    } catch (error) {
      const message = userFacingMessage(
        error instanceof Error ? error.message : "",
        "请检查服务器配置或认证信息后重试",
      );
      set({
        tabs: get().tabs.map((item) =>
          item.id === localId
            ? { ...item, status: "error", errorMessage: message }
            : item,
        ),
      });
      toast.error("连接失败", message);
      return null;
    }
  },

  closeTab: async (tabId) => {
    const state = get();
    const tab = state.tabs.find((item) => item.id === tabId);
    if (!tab) return;
    disconnectNotified.delete(tabId);
    autoReconnectAttempts.delete(tabId);
    if (tab.status === "ready") await api.closeTerminal(tabId);
    /* xterm 实例跟随标签销毁；放在 closeTerminal 之后，先停后端会话再释放渲染资源 */
    disposeTerminal(tabId);

    let panes = get().panes.map((pane) => stripTab(pane, tabId));
    let grid = get().grid;

    // 分组被搬空且不是最后一个分组时移除它（VS Code closeEmptyGroups）
    if (grid && countLeaves(grid) > 1) {
      for (const pane of panes.filter((item) => item.tabIds.length === 0)) {
        panes = panes.filter((item) => item.id !== pane.id);
        grid = removeLeaf(grid, pane.id);
      }
    }

    const leafIds = collectLeafIds(grid);
    const activePaneId = panes.some((pane) => pane.id === get().activePaneId)
      ? get().activePaneId
      : (leafIds[0] ?? panes[0]?.id ?? null);

    set({
      tabs: get().tabs.filter((item) => item.id !== tabId),
      panes,
      grid,
      activePaneId,
    });
  },

  closeAllForServer: async (serverId) => {
    const tabs = get().tabs.filter((tab) => tab.serverId === serverId);
    for (const tab of tabs) {
      await get().closeTab(tab.id);
    }
  },

  closeOtherTabs: async (paneId, tabId) => {
    const pane = get().panes.find((item) => item.id === paneId);
    if (!pane) return;
    for (const id of pane.tabIds.filter((item) => item !== tabId)) {
      await get().closeTab(id);
    }
  },

  closeTabsToRight: async (paneId, tabId) => {
    const pane = get().panes.find((item) => item.id === paneId);
    if (!pane) return;
    const index = pane.tabIds.indexOf(tabId);
    if (index < 0) return;
    for (const id of pane.tabIds.slice(index + 1)) {
      await get().closeTab(id);
    }
  },

  closeTabsToLeft: async (paneId, tabId) => {
    const pane = get().panes.find((item) => item.id === paneId);
    if (!pane) return;
    const index = pane.tabIds.indexOf(tabId);
    if (index <= 0) return;
    for (const id of pane.tabIds.slice(0, index)) {
      await get().closeTab(id);
    }
  },

  closeTabsInPane: async (paneId) => {
    const pane = get().panes.find((item) => item.id === paneId);
    if (!pane) return;
    for (const id of [...pane.tabIds]) {
      await get().closeTab(id);
    }
  },

  focusTab: (tabId) => {
    const pane = get().panes.find((item) => item.tabIds.includes(tabId));
    if (!pane) return;
    set({
      activePaneId: pane.id,
      panes: get().panes.map((item) =>
        item.id === pane.id ? { ...item, activeTabId: tabId } : item,
      ),
    });
  },

  setActiveTab: (paneId, tabId) =>
    set({
      activePaneId: paneId,
      panes: get().panes.map((pane) =>
        pane.id === paneId ? { ...pane, activeTabId: tabId } : pane,
      ),
    }),

  setActivePane: (paneId) => set({ activePaneId: paneId }),

  renameTab: (tabId, title) => {
    const next = title.trim();
    if (!next) return;
    set({
      tabs: get().tabs.map((tab) =>
        tab.id === tabId ? { ...tab, title: next } : tab,
      ),
    });
  },

  reorderTab: (tabId, targetIndex) => {
    const pane = get().panes.find((item) => item.tabIds.includes(tabId));
    if (!pane) return;
    const from = pane.tabIds.indexOf(tabId);
    const ids = [...pane.tabIds];
    ids.splice(from, 1);
    ids.splice(Math.max(0, Math.min(targetIndex, ids.length)), 0, tabId);
    set({
      panes: get().panes.map((item) =>
        item.id === pane.id ? { ...item, tabIds: ids } : item,
      ),
    });
  },

  setDirty: (tabId, dirty) =>
    set({
      tabs: get().tabs.map((tab) =>
        tab.id === tabId ? { ...tab, dirty } : tab,
      ),
    }),

  /**
   * 终端断开：标签态 + 提示 + 可选自动重连。
   *
   * <p>为什么要有这一步：后端会回收「长时间无人观看」的终端，SSH 也可能掉线，
   * 以前这些情况下前端只是轮询不再返回内容，用户看到的是「终端卡住」，完全没有提示。
   */
  markDisconnected: (tabId, reason) => {
    const tab = get().tabs.find((item) => item.id === tabId);
    if (!tab || tab.status === "closed") return;

    const pane = get().panes.find((item) => item.tabIds.includes(tabId));
    const safeReason = userFacingMessage(reason, "连接已断开，请重新连接");
    set({
      tabs: get().tabs.map((item) =>
        item.id === tabId
          ? { ...item, status: "closed", dirty: false, errorMessage: safeReason }
          : item,
      ),
    });

    /* 每个标签每次断开只提示一次，避免轮询重试时刷屏 */
    if (!disconnectNotified.has(tabId)) {
      disconnectNotified.add(tabId);
      toast.error("连接已断开", safeReason);
    }

    /* 自动重连：跟随设置开关，且每个标签只自动重试一次 */
    const { autoReconnect } = useUiStore.getState().settings;
    if (!autoReconnect) return;
    if ((autoReconnectAttempts.get(tabId) ?? 0) >= 1) return;
    autoReconnectAttempts.set(tabId, 1);

    const server = useServerStore.getState().servers.find((item) => item.id === tab.serverId);
    if (!server) return;
    void (async () => {
      await get().closeTab(tabId);
      const reopened = await get().openTab(server, {
        paneId: pane?.id,
        forceNew: true,
      });
      if (reopened) {
        /* 重连成功后清掉「已提示」标记，下一次真正的断开仍然要提示 */
        disconnectNotified.delete(reopened.id);
        autoReconnectAttempts.delete(reopened.id);
        toast.info("已重新连接", `${server.name} 的终端已恢复`);
      }
    })();
  },

  splitEditor: async (direction = "right") => {
    const state = get();
    const activePane =
      state.panes.find((pane) => pane.id === state.activePaneId) ??
      state.panes[0];

    if (!activePane) {
      toast.info("先连接一台服务器再分屏");
      return;
    }

    const referenceTab = state.tabs.find(
      (tab) => tab.id === activePane.activeTabId,
    );
    const pane = createPane();
    const root = state.grid ?? createLeaf(activePane.id);

    set({
      panes: [...state.panes, pane],
      grid: addLeaf(root, activePane.id, direction, pane.id),
      activePaneId: pane.id,
    });

    if (!referenceTab) return;

    const server = useServerStore
      .getState()
      .servers.find((item) => item.id === referenceTab.serverId);
    if (!server) return;

    await get().openTab(server, { paneId: pane.id, forceNew: true });
  },

  closeGroup: async (paneId) => {
    const pane = get().panes.find((item) => item.id === paneId);
    if (!pane) return;

    // 最后一个分组：只清空标签，分组本身保留（VS Code removeGroup 拒绝删除最后一组）
    if (countLeaves(get().grid) <= 1) {
      for (const tabId of [...pane.tabIds]) {
        await get().closeTab(tabId);
      }
      return;
    }

    for (const tabId of [...pane.tabIds]) {
      const tab = get().tabs.find((item) => item.id === tabId);
      if (tab?.status === "ready") await api.closeTerminal(tabId);
    }

    const panes = get().panes.filter((item) => item.id !== paneId);
    const grid = removeLeaf(get().grid, paneId);
    const leafIds = collectLeafIds(grid);

    set({
      tabs: get().tabs.filter((tab) => !pane.tabIds.includes(tab.id)),
      panes,
      grid,
      activePaneId: panes.some((item) => item.id === get().activePaneId)
        ? get().activePaneId
        : (leafIds[0] ?? panes[0]?.id ?? null),
    });
  },

  moveTab: (tabId, targetPaneId, direction) => {
    const state = get();
    const tab = state.tabs.find((item) => item.id === tabId);
    const source = state.panes.find((item) => item.tabIds.includes(tabId));
    if (!tab || !source) return;
    // 落回原分组且无方向：仅激活，不改变顺序
    if (!direction && source.id === targetPaneId) {
      set({ activePaneId: targetPaneId });
      return;
    }

    let panes = state.panes.map((pane) => stripTab(pane, tabId));
    let grid = state.grid;
    let activePaneId = targetPaneId;

    if (direction) {
      const pane = createPane(tabId);
      panes = [...panes, pane];
      grid = grid
        ? addLeaf(grid, targetPaneId, direction, pane.id)
        : createLeaf(pane.id);
      activePaneId = pane.id;
    } else {
      panes = panes.map((pane) =>
        pane.id === targetPaneId
          ? { ...pane, tabIds: [...pane.tabIds, tabId], activeTabId: tabId }
          : pane,
      );
    }

    // 源分组被搬空 → 移除（editorPart：sourceView.isEmpty 时 removeGroup）
    if (grid && countLeaves(grid) > 1) {
      for (const pane of panes.filter((item) => item.tabIds.length === 0)) {
        panes = panes.filter((item) => item.id !== pane.id);
        grid = removeLeaf(grid, pane.id);
      }
    }

    set({
      panes,
      grid,
      activePaneId: panes.some((pane) => pane.id === activePaneId)
        ? activePaneId
        : (collectLeafIds(grid)[0] ?? panes[0]?.id ?? null),
    });
  },

  setBranchSizes: (branchId, sizes) =>
    set({ grid: updateBranchSizes(get().grid, branchId, sizes) }),

  moveGroup: (sourcePaneId, targetPaneId, direction) => {
    if (sourcePaneId === targetPaneId) return;
    const grid = moveLeaf(get().grid, sourcePaneId, targetPaneId, direction);
    if (!grid) return;
    // 激活被移动的分组（EditorPart.moveGroup 结束后 activateGroup(targetGroup)）
    set({ grid, activePaneId: sourcePaneId });
  },

  mergeGroup: (sourcePaneId, targetPaneId) => {
    const state = get();
    if (sourcePaneId === targetPaneId) return;
    const source = state.panes.find((pane) => pane.id === sourcePaneId);
    const target = state.panes.find((pane) => pane.id === targetPaneId);
    if (!source || !target) return;

    const panes = state.panes
      .filter((pane) => pane.id !== sourcePaneId)
      .map((pane) =>
        pane.id === targetPaneId
          ? {
            ...pane,
            tabIds: [...pane.tabIds, ...source.tabIds],
            activeTabId: source.activeTabId ?? pane.activeTabId,
          }
          : pane,
      );

    set({
      panes,
      grid: removeLeaf(state.grid, sourcePaneId),
      activePaneId: targetPaneId,
    });
  },

  cycleTab: (delta) => {
    const state = get();
    const pane = state.panes.find((item) => item.id === state.activePaneId);
    if (!pane || pane.tabIds.length < 2 || !pane.activeTabId) return;
    const index = pane.tabIds.indexOf(pane.activeTabId);
    const next =
      (index + delta + pane.tabIds.length) % pane.tabIds.length;
    get().setActiveTab(pane.id, pane.tabIds[next]);
  },

  dropOnTab: (tabId, paneId, index) => {
    const source = get().panes.find((pane) => pane.tabIds.includes(tabId));
    if (!source) return;
    if (source.id !== paneId) get().moveTab(tabId, paneId);
    get().reorderTab(tabId, index);
    get().setActiveTab(paneId, tabId);
  },
}));
