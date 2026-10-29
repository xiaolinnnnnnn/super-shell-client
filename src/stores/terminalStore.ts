import { create } from "zustand";
import type { PaneDirection, TerminalPane, TerminalTab } from "../types/terminal";
import type { ServerProfile } from "../types/server";
import { api } from "../utils/api";
import { toast } from "./toastStore";

interface OpenOptions {
  paneId?: string;
  forceNew?: boolean;
}

interface TerminalState {
  tabs: TerminalTab[];
  panes: TerminalPane[];
  activePaneId: string | null;
  layout: PaneDirection;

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
  splitPane: (direction?: PaneDirection) => Promise<void>;
  toggleLayout: () => void;
  closePane: (paneId: string) => Promise<void>;
}

const createPane = (tabId: string | null = null): TerminalPane => ({
  id: `pane-${crypto.randomUUID()}`,
  tabIds: tabId ? [tabId] : [],
  activeTabId: tabId,
});

export const useTerminalStore = create<TerminalState>((set, get) => ({
  tabs: [],
  panes: [],
  activePaneId: null,
  layout: "single",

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

    let targetPaneId = paneId ?? get().activePaneId;
    if (!targetPaneId || !get().panes.some((pane) => pane.id === targetPaneId)) {
      const pane = createPane();
      set({
        panes: [...get().panes, pane],
        activePaneId: pane.id,
        layout: get().panes.length === 0 ? "single" : get().layout,
      });
      targetPaneId = pane.id;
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
      panes: get().panes.map((pane) =>
        pane.id === targetPaneId
          ? {
            ...pane,
            tabIds: [...pane.tabIds, localId],
            activeTabId: localId,
          }
          : pane,
      ),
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
      return ready;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "无法建立 SSH 会话";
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
    const tab = get().tabs.find((item) => item.id === tabId);
    if (!tab) return;
    if (tab.status === "ready") await api.closeTerminal(tabId);

    const panes = get()
      .panes.map((pane) => {
        if (!pane.tabIds.includes(tabId)) return pane;
        const tabIds = pane.tabIds.filter((id) => id !== tabId);
        return {
          ...pane,
          tabIds,
          activeTabId:
            pane.activeTabId === tabId ? (tabIds[0] ?? null) : pane.activeTabId,
        };
      })
      .filter((pane) => pane.tabIds.length > 0);

    set({
      tabs: get().tabs.filter((item) => item.id !== tabId),
      panes,
      activePaneId: panes.some((pane) => pane.id === get().activePaneId)
        ? get().activePaneId
        : (panes[0]?.id ?? null),
      layout: panes.length > 1 ? get().layout : "single",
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

  splitPane: async (direction = "row") => {
    const state = get();
    if (state.panes.length >= 2) {
      toast.info("一期最多两个分屏", "关闭一个分屏后再试");
      return;
    }
    const activePane =
      state.panes.find((pane) => pane.id === state.activePaneId) ??
      state.panes[0];
    const activeTab = state.tabs.find(
      (tab) => tab.id === activePane?.activeTabId,
    );
    if (!activeTab) {
      toast.info("先连接一台服务器再分屏");
      return;
    }
    const server = (await import("./serverStore")).useServerStore
      .getState()
      .servers.find((item) => item.id === activeTab.serverId);
    if (!server) return;

    const pane = createPane();
    set({ panes: [...state.panes, pane], activePaneId: pane.id, layout: direction });
    await get().openTab(server, { paneId: pane.id, forceNew: true });
  },

  toggleLayout: () => {
    if (get().panes.length < 2) {
      void get().splitPane(get().layout === "column" ? "row" : "column");
      return;
    }
    set({ layout: get().layout === "row" ? "column" : "row" });
  },

  closePane: async (paneId) => {
    const pane = get().panes.find((item) => item.id === paneId);
    if (!pane) return;
    for (const tabId of [...pane.tabIds]) {
      await get().closeTab(tabId);
    }
  },
}));
