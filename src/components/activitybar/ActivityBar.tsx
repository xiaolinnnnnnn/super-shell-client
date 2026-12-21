import { memo, useMemo } from "react";
import { useServerStore } from "../../stores/serverStore";
import { useUiStore } from "../../stores/uiStore";
import { ActivityBarItem } from "./ActivityBarItem";
import "./ActivityBar.css";

/* 活动栏不依赖工作台尺寸：memo 避免拖拽分界线时重渲染 */
export const ActivityBar = memo(function ActivityBar() {
  const activity = useUiStore((state) => state.activity);
  const setActivity = useUiStore((state) => state.setActivity);
  const sidebarVisible = useUiStore((state) => state.sidebarVisible);
  const setSidebarVisible = useUiStore((state) => state.setSidebarVisible);
  const overlay = useUiStore((state) => state.overlay);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const runtimes = useServerStore((state) => state.runtimes);

  const connectedCount = useMemo(
    () =>
      Object.values(runtimes).filter((item) => item.status === "connected")
        .length,
    [runtimes],
  );

  // 左栏折叠时，异常连接需要用户处理→活动栏图标给出提示点（§4.10）
  const hasAttention = useMemo(
    () =>
      Object.values(runtimes).some(
        (item) => item.status === "error" || item.status === "disconnected",
      ),
    [runtimes],
  );

  const openCommands = () => {
    if (activity === "commands" && sidebarVisible) {
      setSidebarVisible(false);
      return;
    }
    setActivity("commands");
    setSidebarVisible(true);
  };

  const openServers = () => {
    if (activity === "servers" && sidebarVisible) {
      setSidebarVisible(false);
      return;
    }
    setActivity("servers");
    setSidebarVisible(true);
  };

  return (
    <nav className="xl-activitybar" aria-label="活动栏">
      <div className="xl-activitybar__group">
        <ActivityBarItem
          icon="server"
          label={
            !sidebarVisible && hasAttention
              ? "远程连接（有连接需要处理）"
              : "远程连接"
          }
          shortcut="Ctrl+Shift+E"
          active={activity === "servers" && sidebarVisible}
          onClick={openServers}
          badge={
            !sidebarVisible && hasAttention ? (
              <span className="xl-activitybar__dot" aria-hidden />
            ) : connectedCount > 0 ? (
              <span className="xl-activitybar__badge">{connectedCount}</span>
            ) : undefined
          }
        />
        <ActivityBarItem
          icon="zap"
          label="快捷命令"
          shortcut="Ctrl+Shift+Q"
          active={activity === "commands" && sidebarVisible}
          onClick={openCommands}
        />
        {/* AI 助手不再占用活动栏：面板自带折叠手柄，
         * 显隐入口保留在标题栏按钮、Ctrl+Shift+A 与命令面板 */}
      </div>

      <div className="xl-activitybar__group xl-activitybar__group--bottom">
        <ActivityBarItem
          icon="gear"
          label="设置"
          shortcut="Ctrl+,"
          active={overlay === "settings"}
          onClick={() => openOverlay("settings")}
        />
      </div>
    </nav>
  );
});
