import { useEffect } from "react";
import { ActivityBar } from "../components/activitybar/ActivityBar";
import { AiPanel } from "../components/ai/AiPanel";
import { CommandPalette } from "../components/command/CommandPalette";
import { SettingsDialog } from "../components/settings/SettingsDialog";
import { Sidebar } from "../components/sidebar/Sidebar";
import { StatusBar } from "../components/statusbar/StatusBar";
import { TitleBar } from "../components/titlebar/TitleBar";
import { ConfirmDialog, ContextMenuGuard, Sash, ToastHost } from "../components/ui";
import { ServerForm } from "../components/sidebar/ServerForm";
import { Workspace } from "../components/workspace/Workspace";
import { useResponsiveLayout, SNAP_THRESHOLD } from "../hooks/useResponsiveLayout";
import {
  AUX_DEFAULT,
  AUX_MAX,
  AUX_MIN,
  SIDEBAR_DEFAULT,
  SIDEBAR_MAX,
  SIDEBAR_MIN,
  useUiStore,
} from "../stores/uiStore";
import { runCommand } from "../utils/commands";
import "./MainView.css";

const OVERLAY_SIDEBAR_MAX = 260;
const COMPACT_AUX_WIDTH = AUX_MIN;
const OVERLAY_AUX_MAX = 360;

export function MainView() {
  const layout = useResponsiveLayout();
  const sidebarVisible = useUiStore((state) => state.sidebarVisible);
  const sidebarWidth = useUiStore((state) => state.sidebarWidth);
  const setSidebarWidth = useUiStore((state) => state.setSidebarWidth);
  const auxVisible = useUiStore((state) => state.auxVisible);
  const auxWidth = useUiStore((state) => state.auxWidth);
  const setAuxWidth = useUiStore((state) => state.setAuxWidth);
  const overlayKind = useUiStore((state) => state.overlay);

  const overlay = layout === "overlay";
  /* 主侧栏在 ≤1179（narrow / overlay）一律转为覆盖抽屉：
   * 折叠时组件不挂载（等效宽度 0 + 不展示），手动 Ctrl+B / 活动栏可唤回。 */
  const sidebarOverlay = layout === "narrow" || overlay;
  const effectiveSidebarWidth = sidebarOverlay
    ? Math.min(sidebarWidth, OVERLAY_SIDEBAR_MAX)
    : sidebarWidth;
  const effectiveAuxWidth =
    layout === "compact"
      ? Math.min(auxWidth, COMPACT_AUX_WIDTH)
      : overlay
        ? Math.min(auxWidth, OVERLAY_AUX_MAX)
        : auxWidth;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "F1") {
        event.preventDefault();
        useUiStore.getState().openOverlay("command");
        return;
      }

      if (event.key === "Escape") {
        const ui = useUiStore.getState();
        if (ui.overlay === "command") {
          event.preventDefault();
          ui.closeOverlay();
          return;
        }
        // 设置 / 连接表单对话框自行处理 Esc（含脏数据与主题回滚），此处不再重复关闭
        if (ui.overlay === "settings" || ui.overlay === "server-form") return;
        if (sidebarOverlay && ui.sidebarVisible) {
          event.preventDefault();
          ui.setSidebarVisible(false);
        }
        return;
      }

      const mod = event.ctrlKey || event.metaKey;
      if (!mod) return;
      const key = event.key.toLowerCase();

      if (key === "b" && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        useUiStore.getState().toggleSidebar();
        return;
      }
      if (key === "a" && event.shiftKey) {
        event.preventDefault();
        useUiStore.getState().toggleAux();
        return;
      }
      if (key === "p" && event.shiftKey) {
        event.preventDefault();
        useUiStore.getState().openOverlay("command");
        return;
      }
      // 标题栏搜索框一直挂着 `Ctrl+K` 提示，但此前只注册了 Ctrl+Shift+P / F1，
      // 属于“文案与行为不一致”；按提示补上 Ctrl+K（一期无 chord 键位，不冲突）。
      if (key === "k" && !event.shiftKey && !event.altKey) {
        event.preventDefault();
        useUiStore.getState().openOverlay("command");
        return;
      }
      if (key === ",") {
        event.preventDefault();
        useUiStore.getState().openOverlay("settings");
        return;
      }
      if (key === "`") {
        event.preventDefault();
        runCommand("view.focus-terminal");
        return;
      }
      if (key === "t" && !event.shiftKey) {
        event.preventDefault();
        runCommand("terminal.new-tab");
        return;
      }
      if (key === "w") {
        event.preventDefault();
        runCommand("terminal.close-tab");
        return;
      }
      // Ctrl+Shift+5：部分键盘布局下 event.key 为 "%"
      if (event.shiftKey && (key === "5" || key === "%")) {
        event.preventDefault();
        runCommand("terminal.toggle-split");
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarOverlay]);

  return (
    <div className="xl-workbench">
      <TitleBar />

      <div className="xl-workbench__body">
        <ActivityBar />

        {sidebarVisible && <Sidebar width={effectiveSidebarWidth} />}

        {/* 左：同一条 sash 跨折叠态常驻挂载——面板隐藏后它就变成贴在 ActivityBar 右缘的手柄，
         * 拖拽会话不中断（吸附只需一次起拖）。侧栏转为覆盖抽屉的档位不出手柄。 */}
        {!sidebarOverlay && (
          <Sash
            value={sidebarWidth}
            min={SIDEBAR_MIN}
            max={SIDEBAR_MAX}
            direction={1}
            collapsed={!sidebarVisible}
            onChange={setSidebarWidth}
            onReset={() => setSidebarWidth(SIDEBAR_DEFAULT)}
            label="调整主侧栏宽度"
            snapBelow={SNAP_THRESHOLD}
            onCollapse={() => useUiStore.getState().setSidebarVisible(false)}
            onExpand={() => useUiStore.getState().setSidebarVisible(true)}
          />
        )}

        <Workspace />

        {/* 右：与左侧同理，sash 常驻；overlay 档位 AI 面板走覆盖层，不出手柄 */}
        {!overlay && (
          <Sash
            value={effectiveAuxWidth}
            min={AUX_MIN}
            max={layout === "compact" ? COMPACT_AUX_WIDTH : AUX_MAX}
            direction={-1}
            collapsed={!auxVisible}
            onChange={setAuxWidth}
            onReset={() => setAuxWidth(AUX_DEFAULT)}
            label="调整 AI 面板宽度"
            snapBelow={SNAP_THRESHOLD}
            onCollapse={() => useUiStore.getState().setAuxVisible(false)}
            onExpand={() => useUiStore.getState().setAuxVisible(true)}
          />
        )}

        {auxVisible && <AiPanel width={effectiveAuxWidth} />}

        {sidebarOverlay && sidebarVisible && (
          <div
            className="xl-workbench__scrim"
            aria-hidden
            onPointerDown={() => useUiStore.getState().setSidebarVisible(false)}
          />
        )}
      </div>

      <StatusBar />

      <ToastHost />
      <ContextMenuGuard />
      {/* 连接表单在 ConfirmDialog 之前：同为 fixed 遮罩，后渲染者在上层，
       * “放弃未保存修改”的确认框必须盖在表单上 */}
      {overlayKind === "server-form" && <ServerForm />}
      <ConfirmDialog />
      <CommandPalette />
      <SettingsDialog />
    </div>
  );
}
