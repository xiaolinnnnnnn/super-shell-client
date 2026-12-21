import { useEffect, useRef, useState } from "react";
import { cn } from "../../utils/cn";
import { clamp } from "../../utils/format";
import type { SashState } from "../../utils/splitLayout";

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
  /**
   * 尺寸变化。`live` 表示来自指针拖拽的中间帧——调用方应只更新当屏尺寸，
   * 不要写回持久化状态（VS Code SplitView 拖拽期间尺寸存在视图里，
   * onDidSashEnd 才回写工作台布局）。
   */
  onChange: (value: number, live?: boolean) => void;
  /** 指针拖拽结束且确实移动过：此时才把最终尺寸落库 */
  onEnd?: () => void;
  onReset: () => void;
  /** 从折叠态拉出到阈值以上时显示面板 */
  onExpand?: () => void;
  /**
   * 磁吸折叠：拖到“小于最小尺寸的一半”时收起面板。
   * 对应 SplitView 的 `IView.snap`（sidebarPart.ts / paneCompositePart.ts 均为 true）
   * 与 `resize()` 里的 snapBefore/snapAfter：limitDelta = minDelta ∓ halfMinSize。
   */
  onCollapse?: () => void;
  /**
   * VS Code SashState：决定光标形状与是否可拖拽。
   * 拖到“邻居全到最小尺寸”的位置时只会往一个方向可拖，光标随之变成单向箭头。
   */
  state?: SashState;
  label: string;
}

const STEP = 16;
/** 磁吸阈值 = 最小尺寸的一半（VS Code `Math.floor(viewMinimumSize / 2)`） */
const snapAt = (min: number) => Math.max(1, Math.floor(min / 2));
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
  onExpand,
  onCollapse,
  onEnd,
  state = "enabled",
  label,
}: SashProps) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [near, setNear] = useState(false);
  const side = direction === 1 ? "left" : "right";
  /** 折叠手柄是“拖出来”的独立交互，不参与极限光标语义 */
  const sashState = collapsed ? "enabled" : state;

  /** 拖拽会话只用 refs 承载，effect 不随父组件重渲染而重挂（否则监听器中途失效） */
  const liveRef = useRef({
    value,
    min,
    max,
    direction,
    collapsed,
    onChange,
    onExpand,
    onCollapse,
    onEnd,
    startX: 0,
    startValue: value,
    /**
     * 起拖时的宽度。磁吸收起时写回它，等同 VS Code `setVisible(false, snapBefore.size)`
     * 把宽度存进 cachedVisibleSize——面板保持隐藏，下次 Ctrl+B / 键盘唤回回到原宽度。
     */
    snapValue: value,
  });
  liveRef.current = {
    ...liveRef.current,
    value,
    min,
    max,
    direction,
    collapsed,
    onChange,
    onExpand,
    onCollapse,
    onEnd,
  };
  /** 本次拖拽是否被磁吸收起过：松手时把 cachedVisibleSize 写回 store */
  const snappedRef = useRef(false);
  /** 本次拖拽是否真的产生过位移（决定松手时要不要把尺寸落库） */
  const movedRef = useRef(false);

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
      // 宽度即“指针到分界线的距离”：折叠/展开切换后无需重算基准，可一路连续拖拽。
      const raw = live.startValue + (event.clientX - live.startX) * live.direction;
      const threshold = snapAt(live.min);
      movedRef.current = true;

      /* 折叠态 → 展开：越过半个最小尺寸即唤醒（磁吸恢复）。
       * 宽度取虚拟宽度 raw 本身并夹到最小尺寸——SplitView.resize 里隐藏视图的
       * 起始尺寸是 0，恢复帧算出的就是 `clamp(0 + delta)`，所以面板先以最小宽度
       * 出现，指针再往外移多少就宽多少（不会先跳到收起前的宽度）。 */
      if (live.collapsed) {
        if (raw < threshold || !live.onExpand) return;
        snappedRef.current = false;
        live.onExpand();
        live.onChange(clamp(raw, live.min, live.max));
        live.collapsed = false;
        return;
      }

      /* 展开态 → 折叠：面板先停在最小尺寸，继续拖到半个最小尺寸以内即吸附收起。
       * 折叠不重定基准：VS Code 的 sashDragState.sizes 是起拖那一刻的快照，
       * 收起/展开都沿用同一套虚拟宽度，往回拖只要重新越过阈值就展开。 */
      if (live.onCollapse && raw < threshold) {
        snappedRef.current = true;
        live.onCollapse();
        live.collapsed = true;
        return;
      }

      live.onChange(clamp(raw, live.min, live.max), true);
    };

    const finish = () => {
      /* 折叠态下没拉出阈值就松手（轻拖 / 单纯点一下）：什么都不做。
       * VS Code 里隐藏视图的 sash 只有“拖出来”这一条鼠标路径：
       * onDidReset（双击）遇到隐藏的 snap 视图直接 return，单击更不会触发 change。
       * 键盘唤回（Enter / Home / 方向键）仍走 open(value)。 */
      const live = liveRef.current;
      /* 本次被磁吸收起：把起拖时的宽度写回去（面板仍隐藏），
       * 下次从手柄唤回时才能回到原宽度而不是被夹到的 170。 */
      if (snappedRef.current) {
        live.onChange(clamp(live.snapValue, live.min, live.max));
      }
      /* 尺寸落库只在“确实拖过”的松手时发生：单纯点击分界线不能把当前屏的
       * 挤压尺寸写成新的期望宽度（否则窗口回弹就失效了）。 */
      if (movedRef.current) live.onEnd?.();
      movedRef.current = false;
      snappedRef.current = false;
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
      aria-disabled={sashState === "disabled"}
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
        sashState !== "enabled" && `is-${sashState}`,
      )}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        liveRef.current.startX = event.clientX;
        /* 折叠态起拖以 0 为基准：宽度即“指针到分界线的距离”，
         * 拉出后面板边缘正好跟着指针，不会一下子跳到上次宽度处 */
        liveRef.current.startValue = collapsed ? 0 : value;
        liveRef.current.snapValue = value;
        snappedRef.current = false;
        movedRef.current = false;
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
