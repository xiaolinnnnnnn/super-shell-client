import { useUiStore } from "../../stores/uiStore";
import { ServerList } from "./ServerList";
import "./Sidebar.css";

/**
 * 主侧栏：一期只承载连接列表。
 * 连接表单已改为居中对话框（uiStore.overlay === "server-form"），不再在此处切换视图。
 */
export function Sidebar({ width: widthOverride }: { width?: number }) {
  const width = useUiStore((state) => state.sidebarWidth);

  return (
    <aside
      className="xl-sidebar"
      style={{ width: widthOverride ?? width }}
      aria-label="主侧栏"
    >
      <ServerList />
    </aside>
  );
}
