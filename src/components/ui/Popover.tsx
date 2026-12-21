import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { cn } from "../../utils/cn";
import { SPRING_DEFAULT } from "../../utils/motion";
import { mountFloating } from "./placement";

interface PopoverProps {
  /** 锚点元素；传入后浮层会跟随它定位、滚动时一起移动 */
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "start" | "end";
  /** 与锚点的间距（px），默认 8 */
  gap?: number;
  ariaLabel?: string;
  className?: string;
}

/**
 * 锚点浮层（Apple Popover）：毛玻璃面板 + 小箭头 + 弹簧进出场。
 *
 * <p>定位复用 `mountFloating`（同帧跟随、空间不足自动上翻）；
 * Esc 或点击浮层与锚点之外的区域关闭。
 */
export function Popover({
  anchor,
  open,
  onClose,
  children,
  align = "start",
  gap = 8,
  ariaLabel,
  className,
}: PopoverProps) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!open || !anchor || !ref.current) return undefined;
    const handle = mountFloating(ref.current, {
      getAnchorRect: () =>
        anchor.isConnected ? anchor.getBoundingClientRect() : null,
      align: align === "end" ? "end" : "start",
      gap,
      maxHeight: 360,
      onAnchorGone: onClose,
    });
    return () => handle.destroy();
  }, [open, anchor, align, gap, onClose]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (ref.current?.contains(target) || anchor?.contains(target)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, anchor, onClose]);

  if (!open) return null;

  return createPortal(
    <motion.div
      ref={ref}
      role="dialog"
      aria-label={ariaLabel}
      className={cn("xl-popover", className)}
      initial={{ opacity: 0, scale: 0.96, y: -6 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={SPRING_DEFAULT}
      style={{ transformOrigin: align === "end" ? "top right" : "top left" }}
    >
      <span className="xl-popover__arrow" aria-hidden />
      {children}
    </motion.div>,
    document.body,
  );
}
