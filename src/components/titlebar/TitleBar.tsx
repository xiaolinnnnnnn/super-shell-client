import { memo, useRef } from "react";
import { Icon } from "../ui/Icon";

import type { MouseEvent as ReactMouseEvent } from "react";
import { BrandMark, IconButton } from "../ui";
import { useUiStore } from "../../stores/uiStore";
import { windowApi } from "../../utils/tauriWindow";
import { WindowControls } from "./WindowControls";
import { UserMenu } from "./UserMenu";
import { UpdateBanner } from "./UpdateBanner";
import "./TitleBar.css";
import { switchThemeWithReveal } from "../../utils/themeTransition";

/** 指针位移越过该值才判定为拖拽（物理像素） */
const DRAG_THRESHOLD = 5;
/** 两次 mousedown 的间隔上限，超过则不算双击（毫秒） */
const DOUBLE_CLICK_WINDOW = 380;

const isInteractive = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('button, a, input, textarea, select, [role="button"], [contenteditable="true"]') !== null;

interface TitleBarProps {
  /** full：工作台完整标题栏；minimal：登录/注册等独立页面只保留窗口控制、品牌与主题切换 */
  variant?: "full" | "minimal";
}

/* 标题栏内容不随工作台尺寸变化：memo 避免拖拽分界线时重渲染 */
export const TitleBar = memo(function TitleBar({ variant = "full" }: TitleBarProps) {
  const theme = useUiStore((state) => state.theme);
  const sidebarVisible = useUiStore((state) => state.sidebarVisible);
  const toggleSidebar = useUiStore((state) => state.toggleSidebar);
  const auxVisible = useUiStore((state) => state.auxVisible);
  const toggleAux = useUiStore((state) => state.toggleAux);
  const openOverlay = useUiStore((state) => state.openOverlay);
  const lastDownAt = useRef(0);
  const minimal = variant === "minimal";

  // 无边框窗口的拖拽与双击由这里自管：Tauri 内置 drag-region 在 mousedown 就进入
  // 原生 caption 拖拽循环，双击信号会被该循环吞掉（实测能最大化、无法还原）。
  // 改为「指针位移超阈值才起拖」，双击靠两次 mousedown 的间隔判定，两者互不干扰。
  const onMouseDown = (event: ReactMouseEvent<HTMLElement>) => {
    const api = windowApi;
    if (!api || event.button !== 0) return;
    if (isInteractive(event.target)) {
      // 按钮上的点击不参与双击计数，避免“先点主题再点空白”被误判为双击
      lastDownAt.current = 0;
      return;
    }

    const now = Date.now();
    if (now - lastDownAt.current <= DOUBLE_CLICK_WINDOW) {
      lastDownAt.current = 0;
      event.preventDefault();
      void api.toggleMaximize();
      return;
    }
    lastDownAt.current = now;

    const startX = event.screenX;
    const startY = event.screenY;
    const onMove = (moveEvent: MouseEvent) => {
      if (Math.abs(moveEvent.screenX - startX) + Math.abs(moveEvent.screenY - startY) < DRAG_THRESHOLD) return;
      cleanup();
      lastDownAt.current = 0;
      void api.startDragging();
    };
    const cleanup = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", cleanup);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", cleanup);
  };

  return (
    <header className="xl-titlebar" onMouseDown={onMouseDown}>
      {/* macOS 风格：交通灯置于左侧，品牌名紧随其后 */}
      <WindowControls />

      {!minimal && (
        <div className="xl-titlebar__brand">
          <BrandMark size={20} className="xl-titlebar__logo" />
          <span className="xl-titlebar__name">superShell</span>
        </div>
      )}

      {!minimal && (
        <div className="xl-titlebar__center">
          <button
            type="button"
            className="xl-command-center"
            onClick={() => openOverlay("command")}
          >
            <Icon name="search" aria-hidden />
            <span className="xl-command-center__hint">搜索服务器、执行命令…</span>
            <kbd className="xl-kbd">Ctrl+K</kbd>
          </button>
        </div>
      )}

      <div className="xl-titlebar__right">
        <div className="xl-titlebar__actions">
          {!minimal && (
            <>
              <UpdateBanner />
              <IconButton
                icon="layout-sidebar-left"
                label={sidebarVisible ? "隐藏主侧栏" : "显示主侧栏"}
                shortcut="Ctrl+B"
                active={sidebarVisible}
                onClick={toggleSidebar}
              />
              <IconButton
                icon="layout-sidebar-right"
                label={auxVisible ? "隐藏 AI 面板" : "显示 AI 面板"}
                shortcut="Ctrl+Shift+A"
                active={auxVisible}
                onClick={toggleAux}
              />
            </>
          )}
          <IconButton
            icon="color-mode"
            label={theme === "dark-modern" ? "切换到浅色主题" : "切换到深色主题"}
            onClick={() => switchThemeWithReveal()}
          />
          {!minimal && <UserMenu />}
        </div>
      </div>
    </header>
  );
});
