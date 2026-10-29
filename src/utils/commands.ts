import type { CommandItem } from "../types/command";
import { useApprovalStore } from "../stores/approvalStore";
import { useChatStore } from "../stores/chatStore";
import { useServerStore } from "../stores/serverStore";
import { useTerminalStore } from "../stores/terminalStore";
import { useUiStore } from "../stores/uiStore";
import { toast } from "../stores/toastStore";
import { terminalHandles } from "../components/workspace/terminalRegistry";
import { connectToServer, disconnectServer } from "./session";

/** 当前活动 pane 的标签 */
function getActiveTab() {
  const state = useTerminalStore.getState();
  const pane = state.panes.find((item) => item.id === state.activePaneId);
  return state.tabs.find((tab) => tab.id === pane?.activeTabId) ?? null;
}

/** 命令面板数据源：每次打开时按当前 store 状态重建 */
export function buildCommands(): CommandItem[] {
  const ui = useUiStore.getState();
  const servers = useServerStore.getState().servers;
  const runtimes = useServerStore.getState().runtimes;
  const term = useTerminalStore.getState();

  const showSidebarServers = () => {
    const state = useUiStore.getState();
    state.setActivity("servers");
    state.setSidebarVisible(true);
  };

  const newTerminalTab = () => {
    const tab = getActiveTab();
    const server = useServerStore
      .getState()
      .servers.find((item) => item.id === tab?.serverId);
    if (!server) {
      toast.info("先连接一台服务器", "Ctrl+T 会复用当前终端所在的服务器");
      return;
    }
    void useTerminalStore.getState().openTab(server, { forceNew: true });
  };

  const closeTerminalTab = () => {
    const tab = getActiveTab();
    if (!tab) return;
    const close = () => void useTerminalStore.getState().closeTab(tab.id);
    if (tab.dirty) {
      useUiStore.getState().requestConfirm({
        title: "终端仍在运行",
        message: `「${tab.title}」有正在运行的任务，关闭后会话将结束。`,
        confirmLabel: "关闭终端",
        tone: "danger",
        onConfirm: close,
      });
      return;
    }
    close();
  };

  const commands: CommandItem[] = [
    {
      id: "server.create",
      title: "新建服务器连接",
      category: "服务器",
      icon: "add",
      run: () => {
        const state = useUiStore.getState();
        state.setActivity("servers");
        state.setSidebarVisible(true);
        useServerStore.getState().startCreate();
      },
    },
    {
      id: "server.refresh",
      title: "刷新连接列表",
      category: "服务器",
      icon: "refresh",
      run: () => void useServerStore.getState().load(),
    },
    {
      id: "server.show",
      title: "显示服务器列表",
      category: "服务器",
      icon: "list-unordered",
      run: showSidebarServers,
    },
  ];

  for (const server of servers) {
    const connected =
      runtimes[server.id]?.status === "connected" ||
      term.tabs.some(
        (tab) => tab.serverId === server.id && tab.status === "ready",
      );
    commands.push({
      id: `server.${connected ? "disconnect" : "connect"}.${server.id}`,
      title: `${connected ? "断开" : "连接"}：${server.name}`,
      category: "服务器",
      icon: connected ? "debug-disconnect" : "plug",
      run: () =>
        connected
          ? void disconnectServer(server.id)
          : void connectToServer(server),
    });
  }

  commands.push(
    {
      id: "view.toggle-sidebar",
      title: "切换左侧栏",
      category: "视图",
      icon: "layout-sidebar-left",
      shortcut: "Ctrl+B",
      run: () => ui.toggleSidebar(),
    },
    {
      id: "view.toggle-aux",
      title: ui.auxVisible ? "隐藏 AI 助手" : "显示 AI 助手",
      category: "视图",
      icon: "sparkle",
      shortcut: "Ctrl+Shift+A",
      run: () => ui.toggleAux(),
    },
    {
      id: "view.toggle-theme",
      title:
        ui.theme === "dark-modern" ? "切换到浅色主题" : "切换到深色主题",
      category: "视图",
      icon: "color-mode",
      run: () => useUiStore.getState().toggleTheme(),
    },
    {
      id: "view.focus-terminal",
      title: "聚焦终端",
      category: "视图",
      icon: "terminal",
      shortcut: "Ctrl+`",
      run: () => {
        const tab = getActiveTab();
        if (!tab) return;
        terminalHandles.get(tab.id)?.focus();
      },
    },
    {
      id: "terminal.new-tab",
      title: "新建终端标签",
      category: "终端",
      icon: "add",
      shortcut: "Ctrl+T",
      run: newTerminalTab,
    },
    {
      id: "terminal.close-tab",
      title: "关闭当前终端标签",
      category: "终端",
      icon: "close",
      shortcut: "Ctrl+W",
      run: closeTerminalTab,
    },
    {
      id: "terminal.toggle-split",
      title: "切换分屏方向",
      category: "终端",
      icon: "split-horizontal",
      shortcut: "Ctrl+Shift+5",
      run: () => void term.toggleLayout(),
    },
    {
      id: "terminal.find",
      title: "在终端中查找",
      category: "终端",
      icon: "search",
      shortcut: "Ctrl+F",
      run: () => {
        const tab = getActiveTab();
        if (!tab) return;
        window.dispatchEvent(
          new CustomEvent("xl:terminal-find", { detail: { tabId: tab.id } }),
        );
      },
    },
    {
      id: "ai.new-session",
      title: "新建 AI 对话",
      category: "AI",
      icon: "add",
      run: () => {
        useUiStore.getState().setAuxVisible(true);
        useChatStore.getState().newSession();
      },
    },
    {
      id: "ai.history",
      title: "打开会话历史",
      category: "AI",
      icon: "history",
      run: () => {
        useUiStore.getState().setAuxVisible(true);
        useChatStore.getState().setHistoryOpen(true);
      },
    },
    {
      id: "ai.optimize",
      title: "优化当前提示词",
      category: "AI",
      icon: "sparkle",
      run: () => {
        useUiStore.getState().setAuxVisible(true);
        void useChatStore.getState().optimize();
      },
    },
    {
      id: "ai.mode.manual",
      title: "权限模式：手动审批",
      category: "AI",
      icon: "shield",
      run: () => {
        useApprovalStore.getState().setMode("manual");
        toast.info("权限模式已切换", "手动审批：每条命令都需要确认");
      },
    },
    {
      id: "ai.mode.auto",
      title: "权限模式：自动审批",
      category: "AI",
      icon: "zap",
      run: () => {
        useApprovalStore.getState().setMode("auto");
        toast.info("权限模式已切换", "自动审批：卡片倒计时后自动执行");
      },
    },
    {
      id: "ai.mode.full",
      title: "权限模式：完全访问",
      category: "AI",
      icon: "unlock",
      run: () => {
        useApprovalStore.getState().setMode("full");
        toast.warning("权限模式已切换", "完全访问：AI 将直接执行命令");
      },
    },
    {
      id: "ai.mode.custom",
      title: "权限模式：自定义",
      category: "AI",
      icon: "settings-gear",
      run: () => {
        useApprovalStore.getState().setMode("custom");
        toast.info("权限模式已切换", "自定义：按规则匹配允许 / 询问 / 禁止");
      },
    },
    {
      id: "settings.open",
      title: "打开设置",
      category: "设置",
      icon: "gear",
      shortcut: "Ctrl+,",
      run: () => useUiStore.getState().openOverlay("settings"),
    },
    {
      id: "settings.command-center",
      title: "命令面板",
      category: "设置",
      icon: "search",
      shortcut: "Ctrl+Shift+P",
      run: () => useUiStore.getState().openOverlay("command"),
    },
    {
      id: "settings.about",
      title: "关于 XLSSH",
      category: "设置",
      icon: "info",
      run: () => useUiStore.getState().openOverlay("settings"),
    },
  );

  return commands;
}

/** 快捷键入口：按当前状态重建命令并执行，找不到时返回 false */
export function runCommand(id: string): boolean {
  const command = buildCommands().find((item) => item.id === id);
  if (!command) return false;
  command.run();
  return true;
}
