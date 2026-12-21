import { memo } from "react";
import { useUiStore } from "../../stores/uiStore";
import { ServerList } from "./ServerList";
import { QuickCommandsPanel } from "./QuickCommandsPanel";
import "./Sidebar.css";

/**
 * 主侧栏：连接列表 / 快捷命令两个视图，由活动栏切换。
 * 连接表单已改为居中对话框（uiStore.overlay === "server-form"），不在此处切换。
 *
 * 宽度由工作台以 CSS 变量 `--xl-sidebar-w` 下发（VS Code 也是直接给 part 容器写
 * style）：拖拽分界线时只改宽度，列表子树不参与逐帧渲染。
 */
export const Sidebar = memo(function Sidebar() {
  const activity = useUiStore((state) => state.activity);

  return (
    <aside className="xl-sidebar" aria-label="主侧栏">
      {activity === "commands" ? <QuickCommandsPanel /> : <ServerList />}
    </aside>
  );
});
