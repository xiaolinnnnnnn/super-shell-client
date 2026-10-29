import { useEffect, useRef } from "react";
import { useUiStore } from "../../stores/uiStore";
import { Button } from "./Button";

/**
 * 全局确认框：由 uiStore.requestConfirm 驱动，Esc = 取消，焦点在取消按钮上，
 * Tab 在对话框内循环（轻量 focus trap）。
 */
export function ConfirmDialog() {
  const request = useUiStore((state) => state.confirm);
  const resolve = useUiStore((state) => state.resolveConfirm);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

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

  /* 只允许通过按钮（或 Esc）关闭：点遮罩空区域不再误取消 */
  return (
    <div className="xl-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xl-confirm-title"
        className={
          request.tone === "danger" ? "xl-dialog xl-dialog--danger" : "xl-dialog"
        }
      >
        <div className="xl-dialog__header" id="xl-confirm-title">
          <i
            className={
              request.tone === "danger"
                ? "codicon codicon-error"
                : "codicon codicon-question"
            }
            aria-hidden
          />
          <span>{request.title}</span>
        </div>
        <div className="xl-dialog__body">{request.message}</div>
        <div className="xl-dialog__footer">
          <Button onClick={() => resolve(false)}>
            {request.cancelLabel ?? "取消"}
          </Button>
          <Button
            variant={request.tone === "danger" ? "danger" : "primary"}
            onClick={() => resolve(true)}
          >
            {request.confirmLabel ?? "确定"}
          </Button>
        </div>
      </div>
    </div>
  );
}
