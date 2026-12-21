import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { animate, motion, useMotionValue } from "framer-motion";
import { cn } from "../../utils/cn";
import {
  DURATION_SHEET,
  EASE_STANDARD,
  prefersReducedMotion,
  rubberBand,
  SPRING_SOFT,
} from "../../utils/motion";

interface SheetProps {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  ariaLabel?: string;
  ariaLabelledBy?: string;
  className?: string;
  /** 顶部抓取条（支持拖动关闭）；默认显示 */
  showGrabber?: boolean;
}

/**
 * 底部抽屉（Apple Sheet），用于窄屏下的对话框 / 浮层形态。
 *
 * <p>交互遵循 HIG：跟手 1:1、向上越界走阻尼（`rubberBand`），松手按距离与速度
 * 决定关闭或弹簧回弹；再次按下立即接管动画（可中断）。Esc 或点遮罩关闭。
 */
export function Sheet({
  open,
  onClose,
  children,
  ariaLabel,
  ariaLabelledBy,
  className,
  showGrabber = true,
}: SheetProps) {
  const sheetRef = useRef<HTMLDivElement>(null);
  const y = useMotionValue(0);
  const drag = useRef<{
    pointerId: number;
    startY: number;
    lastY: number;
    lastTime: number;
    velocity: number;
    active: boolean;
  } | null>(null);
  const [dragging, setDragging] = useState(false);
  const closing = useRef(false);

  /* 打开时：从底部滑入 / reduced-motion 时直接定位 */
  useEffect(() => {
    if (!open) return undefined;
    closing.current = false;
    drag.current = null;
    setDragging(false);
    const height = sheetRef.current?.offsetHeight ?? 360;
    if (prefersReducedMotion()) {
      y.set(0);
      return undefined;
    }
    y.set(height);
    const controls = animate(y, 0, SPRING_SOFT);
    return () => controls.stop();
  }, [open, y]);

  /* Esc 关闭 */
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const settle = (offset: number, velocity: number) => {
    const height = sheetRef.current?.offsetHeight ?? 360;
    const shouldClose = offset > Math.min(140, height * 0.3) || velocity > 0.65;
    if (prefersReducedMotion()) {
      y.set(0);
      if (shouldClose) onClose();
      return;
    }
    if (shouldClose) {
      if (closing.current) return;
      closing.current = true;
      const controls = animate(y, height, SPRING_SOFT);
      void controls.finished.then(() => {
        closing.current = false;
        onClose();
      });
      return;
    }
    animate(y, 0, SPRING_SOFT);
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    /* 只响应主按键 / 触摸；拖动立即接管正在进行的回弹动画 */
    if (event.button !== 0 && event.pointerType === "mouse") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      lastY: event.clientY,
      lastTime: event.timeStamp,
      velocity: 0,
      active: true,
    };
    closing.current = false;
    setDragging(true);
  };

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || !state.active || state.pointerId !== event.pointerId) return;
    const delta = event.clientY - state.startY;
    const dt = Math.max(1, event.timeStamp - state.lastTime);
    state.velocity = (event.clientY - state.lastY) / dt;
    state.lastY = event.clientY;
    state.lastTime = event.timeStamp;
    /* 向下跟手 1:1；向上越界走橡皮筋阻尼（输出恒小于输入） */
    y.set(delta >= 0 ? delta : -rubberBand(-delta, 160));
  };

  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state || state.pointerId !== event.pointerId) return;
    state.active = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setDragging(false);
    const offset = Math.max(0, y.get());
    settle(offset, state.velocity);
    drag.current = null;
  };

  return createPortal(
    <div className="xl-sheet-root">
      <motion.div
        className="xl-sheet__backdrop"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: DURATION_SHEET, ease: EASE_STANDARD }}
        onClick={onClose}
      />
      <motion.div
        ref={sheetRef}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        className={cn("xl-sheet", dragging && "is-dragging", className)}
        style={{ y }}
      >
        {showGrabber && (
          <div
            className="xl-sheet__grabber"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            <span className="xl-sheet__grabber-bar" aria-hidden />
          </div>
        )}
        <div className="xl-sheet__content">{children}</div>
      </motion.div>
    </div>,
    document.body,
  );
}
