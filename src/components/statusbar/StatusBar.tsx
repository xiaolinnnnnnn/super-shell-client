import { useEffect, useMemo, useState } from "react";
import { useServerStore } from "../../stores/serverStore";
import { useTerminalStore } from "../../stores/terminalStore";
import { useUiStore } from "../../stores/uiStore";
import { useApprovalStore } from "../../stores/approvalStore";
import { PERMISSION_MODES } from "../../types/approval";
import { formatClock } from "../../utils/format";
import { cn } from "../../utils/cn";
import "./StatusBar.css";

export function StatusBar() {
  const servers = useServerStore((state) => state.servers);
  const runtimes = useServerStore((state) => state.runtimes);
  const tabs = useTerminalStore((state) => state.tabs);
  const panes = useTerminalStore((state) => state.panes);
  const activePaneId = useTerminalStore((state) => state.activePaneId);
  const setSidebarVisible = useUiStore((state) => state.setSidebarVisible);
  const theme = useUiStore((state) => state.theme);
  const toggleTheme = useUiStore((state) => state.toggleTheme);
  const mode = useApprovalStore((state) => state.mode);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const connectedRuntimes = useMemo(
    () =>
      Object.values(runtimes).filter(
        (runtime) => runtime.status === "connected",
      ),
    [runtimes],
  );
  // 远程指示器跟随当前活动终端，而不是「第一个已连接项」：
  // 多会话并存时前者会把焦点所在的主机显示成别的服务器。
  const activeTab = useMemo(() => {
    const tabId = panes.find((pane) => pane.id === activePaneId)?.activeTabId;
    return tabId ? tabs.find((tab) => tab.id === tabId) : undefined;
  }, [panes, activePaneId, tabs]);
  const activeConnection =
    connectedRuntimes.find(
      (runtime) => runtime.serverId === activeTab?.serverId,
    ) ?? connectedRuntimes[0];
  const activeServer = activeConnection
    ? servers.find((server) => server.id === activeConnection.serverId)
    : undefined;
  const sessionCount = tabs.filter((tab) => tab.status !== "closed").length;
  const modeLabel =
    PERMISSION_MODES.find((item) => item.id === mode)?.label ?? "手动审批";

  return (
    <footer className="xl-statusbar">
      <div className="xl-statusbar__group">
        <button
          type="button"
          className={cn(
            "xl-statusbar__item",
            activeServer && "xl-statusbar__remote",
          )}
          onClick={() => {
            setSidebarVisible(true);
          }}
        >
          <i className="codicon codicon-remote" aria-hidden />
          <span>
            {activeServer
              ? `${activeServer.username}@${activeServer.host}`
              : "未连接"}
          </span>
        </button>
        <span className="xl-statusbar__item" title="终端会话数">
          <i className="codicon codicon-terminal" aria-hidden />
          <span className="xl-mono">{sessionCount}</span>
        </span>
      </div>

      <div className="xl-statusbar__group xl-statusbar__group--right">
        <span
          className="xl-statusbar__item xl-statusbar__mock"
          title="一期为前端 Mock 数据，未连接真实 SSH 服务"
        >
          MOCK
        </span>
        <span
          className={cn(
            "xl-statusbar__item",
            mode === "full" && "xl-statusbar__mode--full",
            mode === "auto" && "xl-statusbar__mode--auto",
          )}
          title={`权限模式：${modeLabel}`}
        >
          <i className="codicon codicon-shield" aria-hidden />
          {modeLabel}
        </span>
        <button
          type="button"
          className="xl-statusbar__item"
          title={theme === "dark-modern" ? "切换到浅色主题" : "切换到深色主题"}
          aria-label={theme === "dark-modern" ? "切换到浅色主题" : "切换到深色主题"}
          onClick={toggleTheme}
        >
          <i className="codicon codicon-color-mode" aria-hidden />
        </button>
        <span className="xl-statusbar__item xl-mono">
          {formatClock(now)}
        </span>
      </div>
    </footer>
  );
}
