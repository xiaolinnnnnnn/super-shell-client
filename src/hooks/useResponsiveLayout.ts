import { useEffect, useRef, useState } from "react";
import { toast } from "../stores/toastStore";
import { useUiStore } from "../stores/uiStore";

/** 布局档位（§4.10）：枚举而非布尔组合 */
export type LayoutMode = "wide" | "compact" | "narrow" | "overlay";

const COMPACT_MAX = 1279;
const NARROW_MAX = 1179;
const OVERLAY_MAX = 999;

/** 磁吸阈值：面板实际像素宽度低于该值时直接折叠（与 Sash 的 snapBelow 保持一致） */
export const SNAP_THRESHOLD = 100;

export function readLayoutMode(width = window.innerWidth): LayoutMode {
  if (width <= OVERLAY_MAX) return "overlay";
  if (width <= NARROW_MAX) return "narrow";
  if (width <= COMPACT_MAX) return "compact";
  return "wide";
}

/**
 * 窗口宽度驱动的降级策略（VS Code 风格的紧凑布局）：
 * ≥1280 三区并存；1180–1279 AI 收窄并提示一次；
 * ≤1179 左右两栏都默认折叠，左栏转为覆盖抽屉（遮罩由 MainView 渲染），
 * 用户仍可从活动栏手动唤回；折叠由本 Hook 记录的档位回到宽屏时自动恢复。
 */
export function useResponsiveLayout(): LayoutMode {
  const [mode, setMode] = useState<LayoutMode>(readLayoutMode);
  const modeRef = useRef<LayoutMode | null>(null);
  /** 由本 Hook 自动折叠的 AI 面板，回到宽屏时恢复 */
  const autoCollapsed = useRef(false);
  /** 由本 Hook 自动折叠的主侧栏，回到宽屏时恢复 */
  const autoCollapsedSidebar = useRef(false);
  const compactNotified = useRef(false);

  useEffect(() => {
    const apply = (next: LayoutMode) => {
      if (next === modeRef.current) return;
      modeRef.current = next;
      setMode(next);

      const ui = useUiStore.getState();
      if (next === "compact" && !compactNotified.current) {
        compactNotified.current = true;
        toast.info("AI 面板已收窄", "窗口较窄，面板宽度限制为 340px");
      }

      // 主侧栏：≤1179 自动折叠（手动 Ctrl+B 仍可唤回为覆盖抽屉）
      if (next === "narrow" || next === "overlay") {
        if (ui.sidebarVisible) {
          ui.setSidebarVisible(false);
          autoCollapsedSidebar.current = true;
        }
      } else if (autoCollapsedSidebar.current) {
        autoCollapsedSidebar.current = false;
        ui.setSidebarVisible(true);
      }

      // 辅助栏：narrow / overlay 下默认折叠（隐藏不给 Toast，保持操作连贯）
      if (next === "narrow" || next === "overlay") {
        if (ui.auxVisible) {
          ui.setAuxVisible(false);
          autoCollapsed.current = true;
        }
      } else if (autoCollapsed.current) {
        autoCollapsed.current = false;
        ui.setAuxVisible(true);
      }
    };

    /**
     * 窗口宽度变化可能让面板被 CSS 夹到极窄（compact 档夹到 340 以下的部分），
     * 此时同样按磁吸规则直接折叠，与拖拽 Sash 的行为保持一致。
     * 由布局自动折叠的面板会记录到 autoCollapsed*，回宽屏时自动恢复。
     */
    const snapIfTooNarrow = () => {
      const ui = useUiStore.getState();
      const sidebar = document.querySelector<HTMLElement>(".xl-sidebar");
      const aux = document.querySelector<HTMLElement>(".xl-ai");
      if (
        sidebar &&
        ui.sidebarVisible &&
        sidebar.getBoundingClientRect().width < SNAP_THRESHOLD
      ) {
        ui.setSidebarVisible(false);
        autoCollapsedSidebar.current = true;
      }
      if (
        aux &&
        ui.auxVisible &&
        aux.getBoundingClientRect().width < SNAP_THRESHOLD
      ) {
        ui.setAuxVisible(false);
        autoCollapsed.current = true;
      }
    };

    apply(readLayoutMode());
    const onResize = () => {
      apply(readLayoutMode());
      snapIfTooNarrow();
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  return mode;
}
