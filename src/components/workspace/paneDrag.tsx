import { Icon } from "../ui/Icon";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTerminalStore } from "../../stores/terminalStore";
import {
  DRAG_THRESHOLD_PX,
  resolveDropZone,
  zoneLabel,
  zoneOverlayStyle,
  zoneToDirection,
  type DropZone,
  type PaneRect,
} from "./dropZones";

export interface TabDragInfo {
  tabId: string;
  paneId: string;
  label: string;
  icon?: string;
}

export interface GroupDragInfo {
  paneId: string;
  label: string;
}

interface DragPayload {
  kind: "tab" | "group";
  id: string;
  sourcePaneId: string;
  label: string;
  icon?: string;
}

interface HoverTarget {
  paneId: string;
  zone: DropZone;
  rect: PaneRect;
  /** 落在标签上：显示插入竖线并按 index 插入（VS Code tabsContainer.onDrop） */
  tabInsert?: { index: number; left: number; top: number; height: number };
}

interface DragView {
  payload: DragPayload;
  x: number;
  y: number;
  target: HoverTarget | null;
}

interface PaneDragApi {
  beginTabDrag: (event: React.PointerEvent, info: TabDragInfo) => void;
  beginGroupDrag: (event: React.PointerEvent, info: GroupDragInfo) => void;
}

const PaneDragContext = createContext<PaneDragApi | null>(null);

export function usePaneDrag(): PaneDragApi {
  const api = useContext(PaneDragContext);
  if (!api) throw new Error("usePaneDrag 必须在 PaneDragProvider 内使用");
  return api;
}

/**
 * 终端分组拖拽（Pointer Events 版，替代 HTML5 DnD）。
 *
 * 为什么不用 HTML5 drag&drop：
 * - xterm 的 canvas/textarea 会吞掉 dragstart，用户在终端上方拖动时收不到事件；
 * - WebView2 下 dragImage 与 dragover 的坐标抖动明显，吸附判定不稳；
 * - 无法在拖拽过程中实时算出"落在哪块区域"并动画过渡。
 *
 * 这里用指针事件 + elementFromPoint 命中 `[data-pane-id]`，
 * 再由 resolveDropZone 判定左/右/上/下/中心，松手时一次性提交 store。
 */
export function PaneDragProvider({ children }: { children: ReactNode }) {
  const [view, setView] = useState<DragView | null>(null);
  const payloadRef = useRef<DragPayload | null>(null);
  const startedRef = useRef(false);
  const startRef = useRef({ x: 0, y: 0 });

  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const begin = useCallback(
    (event: React.PointerEvent, payload: DragPayload) => {
      if (event.button !== 0) return;
      if ((event.target as HTMLElement).closest("[data-no-drag]")) return;

      payloadRef.current = payload;
      startedRef.current = false;
      startRef.current = { x: event.clientX, y: event.clientY };

      const onMove = (moveEvent: PointerEvent) => {
        const payloadNow = payloadRef.current;
        if (!payloadNow) return;

        const dx = moveEvent.clientX - startRef.current.x;
        const dy = moveEvent.clientY - startRef.current.y;
        if (!startedRef.current) {
          if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return;
          startedRef.current = true;
          document.body.classList.add("xl-drag-active");
        }

        const target = resolveHover(moveEvent.clientX, moveEvent.clientY);
        setView({
          payload: payloadNow,
          x: moveEvent.clientX,
          y: moveEvent.clientY,
          target,
        });
      };

      const finish = (drop: boolean) => {
        window.removeEventListener("pointermove", onMove);
        window.removeEventListener("pointerup", onUp);
        window.removeEventListener("pointercancel", onCancel);
        window.removeEventListener("keydown", onKey);
        document.body.classList.remove("xl-drag-active");
        cleanupRef.current = null;

        const payloadNow = payloadRef.current;
        const started = startedRef.current;
        payloadRef.current = null;
        startedRef.current = false;
        setView(null);

        if (!started) return;
        /* 吞掉松手后紧跟的 click，避免落到别的标签上误触发切换 / 关闭 */
        const swallow = (clickEvent: MouseEvent) => {
          clickEvent.stopPropagation();
          clickEvent.preventDefault();
        };
        window.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(
          () => window.removeEventListener("click", swallow, { capture: true }),
          0,
        );

        if (!drop || !payloadNow) return;

        const dropTarget = resolveHover(
          event.clientX,
          event.clientY,
        );
        // 以最后一次 pointermove 的坐标为准（pointerup 的坐标在部分 WebView 下为 0）
        const last = lastPointRef.current;
        const target = last ? resolveHover(last.x, last.y) : dropTarget;
        if (!target) return;

        const direction = zoneToDirection(target.zone);
        const store = useTerminalStore.getState();

        if (payloadNow.kind === "tab") {
          if (target.tabInsert) {
            store.dropOnTab(payloadNow.id, target.paneId, target.tabInsert.index);
            return;
          }
          store.moveTab(payloadNow.id, target.paneId, direction ?? undefined);
          return;
        }

        if (payloadNow.sourcePaneId === target.paneId) return;
        if (direction) {
          store.moveGroup(payloadNow.sourcePaneId, target.paneId, direction);
        } else {
          store.mergeGroup(payloadNow.sourcePaneId, target.paneId);
        }
      };

      const lastPointRef = { current: { x: event.clientX, y: event.clientY } };
      const onUp = (upEvent: PointerEvent) => {
        lastPointRef.current = { x: upEvent.clientX, y: upEvent.clientY };
        finish(true);
      };
      const onCancel = () => finish(false);
      const onKey = (keyEvent: KeyboardEvent) => {
        if (keyEvent.key === "Escape") finish(false);
      };
      const wrappedMove = (moveEvent: PointerEvent) => {
        lastPointRef.current = { x: moveEvent.clientX, y: moveEvent.clientY };
        onMove(moveEvent);
      };

      window.addEventListener("pointermove", wrappedMove);
      window.addEventListener("pointerup", onUp);
      window.addEventListener("pointercancel", onCancel);
      window.addEventListener("keydown", onKey);
      cleanupRef.current = () => finish(false);
    },
    [],
  );

  const api: PaneDragApi = {
    beginTabDrag: (event, info) =>
      begin(event, {
        kind: "tab",
        id: info.tabId,
        sourcePaneId: info.paneId,
        label: info.label,
        icon: info.icon ?? "terminal",
      }),
    beginGroupDrag: (event, info) =>
      begin(event, {
        kind: "group",
        id: info.paneId,
        sourcePaneId: info.paneId,
        label: info.label,
        icon: "layout",
      }),
  };

  return (
    <PaneDragContext.Provider value={api}>
      {children}
      {view &&
        createPortal(
          <>
            {view.payload.kind === "tab" && view.target?.tabInsert && (
              <div
                className="xl-drop-caret"
                style={{
                  left: view.target.tabInsert.left,
                  top: view.target.tabInsert.top,
                  height: view.target.tabInsert.height,
                }}
              />
            )}
            {view.target && !(view.payload.kind === "tab" && view.target.tabInsert) && (
              <div
                className="xl-drop-target"
                style={{
                  left: view.target.rect.left,
                  top: view.target.rect.top,
                  width: view.target.rect.width,
                  height: view.target.rect.height,
                }}
              >
                <div
                  className={cnZone(view.target.zone)}
                  style={zoneOverlayStyle(view.target.zone)}
                >
                  <span className="xl-drop-target__label">
                    {zoneLabel(view.target.zone)}
                  </span>
                </div>
              </div>
            )}
            <div
              className="xl-drag-ghost"
              style={{ transform: `translate3d(${view.x + 12}px, ${view.y + 10}px, 0)` }}
            >
              <Icon name={view.payload.icon ?? "terminal"} />
              <span>{view.payload.label}</span>
              {view.payload.kind === "group" && (
                <span className="xl-drag-ghost__badge">分组</span>
              )}
            </div>
          </>,
          document.body,
        )}
    </PaneDragContext.Provider>
  );
}

function cnZone(zone: DropZone): string {
  return `xl-drop-target__zone xl-drop-target__zone--${zone}`;
}

/** 命中最上层的终端分组，并算出吸附区域 */
function resolveHover(x: number, y: number): HoverTarget | null {
  const element = document.elementFromPoint(x, y);
  const pane = element?.closest<HTMLElement>("[data-pane-id]");
  if (!pane) return null;
  const paneId = pane.dataset.paneId;
  if (!paneId) return null;

  const body = pane.querySelector<HTMLElement>(".xl-pane__body") ?? pane;
  const rect = body.getBoundingClientRect();
  const paneRect = {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };

  /* 落在标签上 → 插入排序（右半插到后面），不再按几何分屏。
   * 只取真正的标签节点：终端视图也带 data-tab-id，混进来会让下标错位。 */
  const tabElement = element?.closest<HTMLElement>(".xl-tab[data-tab-id]");
  if (tabElement && pane.contains(tabElement)) {
    const tabRect = tabElement.getBoundingClientRect();
    const after = x > tabRect.left + tabRect.width / 2;
    const tabs = Array.from(
      pane.querySelectorAll<HTMLElement>(".xl-tabs__list > .xl-tab[data-tab-id]"),
    );
    const index = Math.max(0, tabs.indexOf(tabElement));
    return {
      paneId,
      zone: "center",
      rect: paneRect,
      tabInsert: {
        index: after ? index + 1 : index,
        left: after ? tabRect.right - 1 : tabRect.left,
        top: tabRect.top + 4,
        height: tabRect.height - 8,
      },
    };
  }

  /* 落在标签栏空白处 → 并入该分组（VS Code tabsContainer.onDrop） */
  if (element?.closest(".xl-tabs")) {
    return { paneId, zone: "center", rect: paneRect };
  }

  return {
    paneId,
    zone: resolveDropZone(paneRect, x, y),
    rect: paneRect,
  };
}
