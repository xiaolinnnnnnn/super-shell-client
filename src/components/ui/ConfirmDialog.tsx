import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { useUiStore } from "../../stores/uiStore";
import { useMediaQuery } from "../../hooks/useMediaQuery";
import { DURATION_ENTER, EASE_STANDARD, SPRING_DEFAULT } from "../../utils/motion";
import { cn } from "../../utils/cn";
import { Button } from "./Button";
import { Icon } from "./Icon";
import { Sheet } from "./Sheet";

/**
 * 全局确认框：由 uiStore.requestConfirm 驱动，Esc = 取消，焦点在取消按钮上，
 * Tab 在对话框内循环（轻量 focus trap）。
 */
export function ConfirmDialog() {
  const request = useUiStore((state) => state.confirm);
  const resolve = useUiStore((state) => state.resolveConfirm);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  /* 窄屏转底部 Sheet（HIG：移动端模态用 Sheet，桌面用居中 Dialog） */
  const narrow = useMediaQuery("(max-width: 560px)");

  useEffect(() => {
    if (!request) return;
    triggerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    dialogRef.current?.querySelector<HTMLButtonElement>(".xl-btn")?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        resolve(false);
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = dialogRef.current.querySelectorAll<HTMLElement>(
        "button:not(:disabled)",
      );
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      if (triggerRef.current && document.contains(triggerRef.current)) {
        triggerRef.current.focus();
      }
    };
  }, [request, resolve]);

  if (!request) return null;

  const danger = request.tone === "danger";
  const body = (
    <>
      <div className="xl-dialog__header" id="xl-confirm-title">
        <Icon name={danger ? "error" : "question"} />
        <span>{request.title}</span>
      </div>
      <div className="xl-dialog__body">{request.message}</div>
      <div className="xl-dialog__footer">
        <Button onClick={() => resolve(false)}>
          {request.cancelLabel ?? "取消"}
        </Button>
        <Button
          variant={danger ? "danger" : "primary"}
          onClick={() => resolve(true)}
        >
          {request.confirmLabel ?? "确定"}
        </Button>
      </div>
    </>
  );

  if (narrow) {
    return (
      <Sheet open onClose={() => resolve(false)} ariaLabelledBy="xl-confirm-title">
        <div
          ref={dialogRef}
          className={cn("xl-dialog", "xl-dialog--in-sheet", danger && "xl-dialog--danger")}
        >
          {body}
        </div>
      </Sheet>
    );
  }

  /* 只允许通过按钮（或 Esc）关闭：点遮罩空区域不再误取消 */
  return (
    <motion.div
      className="xl-backdrop xl-confirm-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DURATION_ENTER, ease: EASE_STANDARD }}
    >
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xl-confirm-title"
        className={danger ? "xl-dialog xl-dialog--danger" : "xl-dialog"}
        initial={{ opacity: 0, y: 10, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_DEFAULT}
      >
        {body}
      </motion.div>
    </motion.div>
  );
}
