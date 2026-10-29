import { useEffect, useRef, useState } from "react";
import { cn } from "../../utils/cn";
import { clamp } from "../../utils/format";

interface SashProps {
  /** 当前宽度；折叠态下它就是“上次宽度”，用于恢复 / 键盘唤回 */
  value: number;
  min: number;
  max: number;
  /** 1：鼠标右移变宽（左侧栏）；-1：鼠标右移变窄（右侧栏） */
  direction: 1 | -1;
  /**
   * 面板是否处于折叠态。折叠时这条 sash 不卸载，而是变成贴在分界线上的窄手柄——
   * 与 VS Code 一致（sash 本身即 collapsed handle），因此一次连续拖拽即可完成
   * “压到阈值→吸附隐藏→继续外拖→重新拉出”，不会出现掉焦点、需要二次起拖。
   */
  collapsed: boolean;
  onChange: (value: number) => void;
  onReset: () => void;
  /**
   * 磁吸阈值：拖拽过程中宽度低于该值就直接吸附隐藏面板（VS Code / Tabby 拖到底即折叠的手感）。
   * 未传时保持原有的“卡在 min”行为。
   */
  snapBelow?: number;
  /** 命中磁吸阈值时隐藏面板 */
  onCollapse?: () => void;
  /** 从折叠态拉出到 min 以上时显示面板 */
  onExpand?: () => void;
  label: string;
}

const STEP = 16;
/** 指针进入折叠手柄内侧该范围即点亮指示线（VS Code 折叠侧栏的感应区手感） */
const HOVER_RANGE = 48;
/** 折叠态拖拽热区：贴在分界线上的窄条，避免吞掉编辑区左侧的点击 */
const HIT_WIDTH = 12;

/**
 * 面板分隔条（展开态）+ 折叠态边缘手柄（同一组件、同一指针会话）。
 * 宽度直接由“指针到分界线的距离”得出：起拖时 startValue + (x - startX) * dir
 * 恒等于该距离（左栏 = x - ActivityBar 右缘，右栏 = 视口右缘 - x），
 * 所以折叠/展开切换后无需重算基准，拖拽可以一路连续。
 */
export function Sash({
  value,
  min,
  max,
  direction,
  collapsed,
  onChange,
  onReset,
  snapBelow,
  onCollapse,
  onExpand,
  label,
}: SashProps) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [near, setNear] = useState(false);
  const side = direction === 1 ? "left" : "right";

  /** 拖拽会话只用 refs 承载，effect 不随父组件重渲染而重挂（否则监听器中途失效） */
  const liveRef = useRef({
    value,
    min,
    max,
    direction,
    collapsed,
    snapBelow,
    onChange,
    onCollapse,
    onExpand,
    startX: 0,
    startValue: value,
  });
  liveRef.current = {
    ...liveRef.current,
    value,
    min,
    max,
    direction,
    collapsed,
    snapBelow,
    onChange,
    onCollapse,
    onExpand,
  };
  const openedRef = useRef(false);
  /** 本次拖拽是否已经把面板磁吸折叠：折叠后直接松手应当保持折叠，不再唤回 */
  const snappedRef = useRef(false);

  /* ---------- 折叠态感应区：只做视觉提示，不拦截点击 ---------- */
  useEffect(() => {
    if (!collapsed || dragging) {
      setNear(false);
      return;
    }
    const onMove = (event: PointerEvent) => {
      const node = nodeRef.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const inside =
        direction === 1
          ? event.clientX >= rect.left - HIT_WIDTH &&
          event.clientX <= rect.left + HOVER_RANGE
          : event.clientX <= rect.right + HIT_WIDTH &&
          event.clientX >= rect.right - HOVER_RANGE;
      setNear(inside);
    };
    const onLeave = () => setNear(false);

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("blur", onLeave);
    return () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("blur", onLeave);
    };
  }, [collapsed, direction, dragging]);

  /* ---------- 拖拽会话：挂载期间跨越折叠/展开，直到松手才结束 ---------- */
  useEffect(() => {
    if (!dragging) return;

    const onMove = (event: PointerEvent) => {
      const live = liveRef.current;
      const raw = live.startValue + (event.clientX - live.startX) * live.direction;

      // 允许下探到 min 以下才有“越拖越窄→啪一下收起”的连续感
      const floor =
        live.snapBelow !== undefined && live.onCollapse
          ? Math.min(live.min, live.snapBelow)
          : live.min;

      if (
        live.snapBelow !== undefined &&
        live.onCollapse &&
        raw < live.snapBelow
      ) {
        if (!live.collapsed) {
          /* 折叠前把宽度定格在起拖值：否则下探写入的宽度会被 store 夹到 min，
           * 之后恢复面板时变成最窄而不是原宽度。 */
          live.onChange(Math.max(live.min, live.startValue));
          live.onCollapse();
          snappedRef.current = true;
        }
        return;
      }

      if (live.collapsed) {
        // 折叠→展开需要真正拖到 min（与 snapBelow 之间留出滞回，避免边界抖动）
        if (raw < live.min || !live.onExpand) return;
        openedRef.current = true;
        live.onExpand();
      }
      live.onChange(clamp(raw, floor, live.max));
    };

    const finish = () => {
      /* 起拖时就是折叠态、松手前始终没拉出过（轻拖未达 min，或只是点了一下）：
       * 从折叠边缘起拖 / 点击本身就代表“要打开”，松手时按上次宽度唤回。
       * 若是本次拖拽刚磁吸折叠的，则尊重用户意图，保持折叠。 */
      const live = liveRef.current;
      if (live.collapsed && !openedRef.current && !snappedRef.current) {
        live.onExpand?.();
        live.onChange(clamp(live.value, live.min, live.max));
      }
      setDragging(false);
    };

    document.body.classList.add("xl-is-resizing");
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finish, { once: true });
    window.addEventListener("pointercancel", finish, { once: true });
    return () => {
      document.body.classList.remove("xl-is-resizing");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
    };
  }, [dragging]);

  const open = (width: number) => {
    onExpand?.();
    onChange(clamp(width, min, max));
  };

  return (
    <div
      ref={nodeRef}
      role="separator"
      aria-orientation="vertical"
      aria-label={collapsed ? `拖拽展开${label}` : label}
      aria-expanded={!collapsed}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Math.round(clamp(value, min, max))}
      tabIndex={0}
      className={cn(
        "xl-sash",
        collapsed && "xl-sash--collapsed",
        collapsed && `xl-sash--collapsed-${side}`,
        collapsed && (near || dragging) && "is-near",
        dragging && "is-dragging",
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        liveRef.current.startX = event.clientX;
        /* 折叠态起拖以 0 为基准：宽度即“指针到分界线的距离”，
         * 拉出后面板边缘正好跟着指针，不会一下子跳到上次宽度处 */
        liveRef.current.startValue = collapsed ? 0 : value;
        openedRef.current = false;
        snappedRef.current = false;
        setDragging(true);
      }}
      onDoubleClick={() => (collapsed ? undefined : onReset())}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          if (!collapsed) return;
          event.preventDefault();
          open(value);
          return;
        }
        if (event.key === "Home") {
          event.preventDefault();
          if (collapsed) open(value);
          else onReset();
          return;
        }
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
        event.preventDefault();
        const step = (event.key === "ArrowRight" ? 1 : -1) * STEP * direction;
        if (collapsed) {
          open(clamp(value, min, max) + step);
          return;
        }
        onChange(clamp(value + step, min, max));
      }}
    />
  );
}
