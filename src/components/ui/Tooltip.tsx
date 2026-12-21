import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../utils/cn";

interface TooltipProps {
  label: string;
  shortcut?: string;
  placement?: "top" | "bottom";
  children: ReactNode;
}

/** 显示延迟 200ms（VS Code hover 节拍），消失立即执行。 */
const SHOW_DELAY = 200;
/** 距离锚点 / 指针的间距（10px）在 overlay.css 的 xl-tooltip--* 里用 transform 施加，
 * 保证“即时跟随指针”与“离锚点 8–12px”两个约束由同一处控制。 */
const VIEWPORT_MARGIN = 8;
/** 竖着放一个提示至少需要的高度（24px 框高 + 10px 间距，留余量） */
const TIP_MIN_SPACE = 40;
/** 上方没空间或左右边界不够时切换到的方向 */
type Side = "above" | "below" | "right" | "left";

/**
 * 这一次 focus 是不是"用户按 Tab 走过来的"。
 *
 * <p>为什么要区分：`settings` 这类对话框关闭时会把焦点还给触发按钮
 * （`SettingsDialog` 的 `triggerRef.current.focus()`），此时 `:focus-visible` 仍然成立，
 * 于是"设置"的悬浮标签会莫名其妙弹出来——用户根本没想看提示。
 * `:focus-visible` 只能区分"键盘 vs 鼠标"，区分不了"走过来的"和"被还回来的"，
 * 所以这里额外记一个最近一次交互是不是 Tab。
 */
let keyboardTab = false;
if (typeof window !== "undefined") {
  window.addEventListener(
    "keydown",
    (event) => {
      keyboardTab = event.key === "Tab";
    },
    true,
  );
  window.addEventListener("pointerdown", () => {
    keyboardTab = false;
  }, true);
}

interface TipPosition {
  x: number;
  y: number;
  side: Side;
}

/**
 * 悬浮提示位置策略（对齐 VS Code hover）：
 * 鼠标场景下锚定指针本身上方 10px；上方空间不足且指针靠左时放右侧 10px；
 * 其余情况落到指针下方 10px。键盘 focus 没有指针坐标，退化为锚定元素中心。
 */
export function Tooltip({
  label,
  shortcut,
  placement = "bottom",
  children,
}: TooltipProps) {
  const id = useId();
  const anchorRef = useRef<HTMLSpanElement>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);
  /** 键盘焦点弹出的提示会自己收起：焦点一直不动时它不能永久挂在那里 */
  const focusHideRef = useRef<number | null>(null);
  const pointerRef = useRef<{ x: number; y: number } | null>(null);
  const [position, setPosition] = useState<TipPosition | null>(null);

  const clearTimer = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const show = useCallback(() => {
    clearTimer();
    timerRef.current = window.setTimeout(() => {
      const pointer = pointerRef.current;
      const rect = anchorRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (pointer) {
        const { x, y } = pointer;
        /* 估算自身宽度（12px 字号，中文≈13px/字，快捷键额外 60px）：
         * 放在指针正上方却会超出左/右边界时，按需求改成“指针左侧/右侧”而非横向偏移，
         * 这样提示始终贴着指针，不会因为视口钳制而漂到远处。 */
        const estimated = Math.min(
          300,
          label.length * 13 + (shortcut ? 60 : 16),
        );
        let side: Side = "above";
        if (y < 46) {
          // 上方放不下：靠左的锚点向右展开，否则落到下方
          side = x < window.innerWidth / 2 ? "right" : "below";
        } else if (
          x - estimated / 2 < VIEWPORT_MARGIN &&
          x + 10 + estimated < window.innerWidth
        ) {
          side = "right";
        } else if (
          x + estimated / 2 > window.innerWidth - VIEWPORT_MARGIN &&
          x - 10 - estimated > 0
        ) {
          side = "left";
        }
        setPosition({ x, y, side });
        return;
      }
      /*
       * 键盘 focus：没有指针坐标，锚定元素中心。
       *
       * <p>这里必须按**真实可用空间**翻转方向，不能照搬 placement：
       * 活动栏最底下的"设置"按钮下方只剩状态栏 22px，按 placement=bottom 摆在下面，
       * 提示会整个落到窗口外——表现就是提示出现在左下角、还被切掉一半。
       */
      scheduleFocusHide();
      const cx = rect.left + rect.width / 2;
      const spaceBelow = window.innerHeight - rect.bottom;
      const spaceAbove = rect.top;
      const below = placement === "bottom"
        ? spaceBelow >= TIP_MIN_SPACE || spaceAbove < TIP_MIN_SPACE
        : spaceAbove < TIP_MIN_SPACE;
      setPosition({
        x: cx,
        y: below ? rect.bottom : rect.top,
        side: below ? "below" : "above",
      });
    }, SHOW_DELAY);
  }, [label, placement, shortcut]);

  const clearFocusHide = () => {
    if (focusHideRef.current !== null) {
      window.clearTimeout(focusHideRef.current);
      focusHideRef.current = null;
    }
  };

  /** 键盘提示的收尾计时（4s）：只作用于"按 Tab 弹出来"的那条，悬停提示由指针离开负责收起 */
  const scheduleFocusHide = () => {
    clearFocusHide();
    focusHideRef.current = window.setTimeout(() => {
      focusHideRef.current = null;
      setPosition(null);
    }, 4_000);
  };

  const hide = () => {
    clearTimer();
    clearFocusHide();
    setPosition(null);
  };

  /* 渲染后实测尺寸再做视口钳制：横向保证不出左右边界，纵向保证不被上/下边缘切掉
   * （"远程连接"靠左、"隐藏 AI 助手"靠右、活动栏最底部的"设置"都踩过） */
  useLayoutEffect(() => {
    const el = tipRef.current;
    if (!el) return;
    el.style.marginLeft = "0px";
    el.style.marginTop = "0px";
    const box = el.getBoundingClientRect();
    let dx = 0;
    if (box.left < VIEWPORT_MARGIN) dx = VIEWPORT_MARGIN - box.left;
    else if (box.right > window.innerWidth - VIEWPORT_MARGIN) {
      dx = window.innerWidth - VIEWPORT_MARGIN - box.right;
    }
    if (dx !== 0) el.style.marginLeft = `${Math.round(dx)}px`;
    let dy = 0;
    if (box.top < VIEWPORT_MARGIN) dy = VIEWPORT_MARGIN - box.top;
    else if (box.bottom > window.innerHeight - VIEWPORT_MARGIN) {
      dy = window.innerHeight - VIEWPORT_MARGIN - box.bottom;
    }
    if (dy !== 0) el.style.marginTop = `${Math.round(dy)}px`;
  }, [position]);

  useEffect(
    () => () => {
      clearTimer();
      clearFocusHide();
    },
    [],
  );

  /* 窗口尺寸/滚动变化后旧坐标就失效了，直接收起，避免提示“卡”在旧位置（1024 截图里就出现过） */
  useEffect(() => {
    if (!position) return;
    const dismiss = () => setPosition(null);
    window.addEventListener("resize", dismiss);
    window.addEventListener("scroll", dismiss, true);
    return () => {
      window.removeEventListener("resize", dismiss);
      window.removeEventListener("scroll", dismiss, true);
    };
  }, [position]);

  return (
    <>
      <span
        ref={anchorRef}
        className="xl-tooltip-anchor"
        aria-describedby={position ? id : undefined}
        onPointerEnter={(event) => {
          pointerRef.current = { x: event.clientX, y: event.clientY };
          show();
        }}
        onPointerMove={(event) => {
          // 指针移动时同步锚点，并重新起算 200ms 延迟（避免拿着旧坐标出提示）
          pointerRef.current = { x: event.clientX, y: event.clientY };
          if (!position) show();
        }}
        onPointerLeave={hide}
        onFocus={() => {
          /*
           * 只有"用户按 Tab 走过来"才弹标签。
           *
           * 点击按钮同样会 focus（正在操作它，不是想看提示）；
           * 关掉对话框后焦点会被还给触发按钮，那时也不该弹。
           */
          if (!keyboardTab) return;
          pointerRef.current = null;
          show();
        }}
        onBlur={hide}
      >
        {children}
      </span>
      {position &&
        createPortal(
          <div
            id={id}
            ref={tipRef}
            role="tooltip"
            className={cn("xl-tooltip", `xl-tooltip--${position.side}`)}
            style={{ left: position.x, top: position.y }}
          >
            <span title={label}>{label}</span>
            {shortcut && <kbd className="xl-kbd">{shortcut}</kbd>}
          </div>,
          document.body,
        )}
    </>
  );
}
