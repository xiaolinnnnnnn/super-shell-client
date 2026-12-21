import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { usePermissionPrompt } from "../../stores/permissionPrompt";
import {
  DURATION_ENTER,
  EASE_STANDARD,
  SPRING_DEFAULT,
} from "../../utils/motion";
import { Button } from "../ui";
import { Icon } from "../ui/Icon";
import "./FullAccessDialog.css";

/**
 * 开启「完全访问」前的风险确认弹窗。
 *
 * <p>由 `confirmFullAccess()` 驱动；必须勾选「我已了解风险，并愿意继续」后
 * 深红「确认开启」才可用。Esc / 取消 / 非确认路径一律返回 false，模式保持不变。
 */
export function FullAccessDialog() {
  const open = usePermissionPrompt((state) => state.open);
  const settle = usePermissionPrompt((state) => state.settle);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    setAcknowledged(false);
    triggerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    /* 延后一帧聚焦「取消」：等关闭下拉 / 命令面板的收尾聚焦都结束后再落点，
     * 否则会被它们的 focus 还原抢走，键盘用户会落在背景控件上 */
    const frame = window.requestAnimationFrame(() => {
      dialogRef.current
        ?.querySelector<HTMLButtonElement>(".xl-fullaccess__footer .xl-btn")
        ?.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        settle(false);
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const focusable = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          "button:not(:disabled), input:not(:disabled)",
        ),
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

    /* 捕获阶段监听：Esc 只关闭这一层，不连带关闭身后的设置对话框 */
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown, true);
      if (triggerRef.current && document.contains(triggerRef.current)) {
        triggerRef.current.focus();
      }
    };
  }, [open, settle]);

  if (!open) return null;

  return (
    <motion.div
      className="xl-backdrop xl-fullaccess-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DURATION_ENTER, ease: EASE_STANDARD }}
    >
      <motion.div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="xl-fullaccess-title"
        aria-describedby="xl-fullaccess-desc"
        className="xl-dialog xl-fullaccess"
        initial={{ opacity: 0, y: 10, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_DEFAULT}
      >
        <header className="xl-fullaccess__header">
          <span className="xl-fullaccess__badge" aria-hidden>
            <Icon name="warning" />
          </span>
          <h2 id="xl-fullaccess-title" className="xl-fullaccess__title">
            确认开启完全放开？
          </h2>
        </header>

        <div className="xl-fullaccess__body">
          <p id="xl-fullaccess-desc" className="xl-fullaccess__desc">
            开启后，AI 将减少确认步骤，并可直接执行更多操作，包括敏感操作、文件修改或外部执行。
          </p>
          <p className="xl-fullaccess__note">
            仅建议在你信任当前任务时使用。
          </p>
          {/* 整行可点：点文字或空白都能勾选 */}
          <label className="xl-fullaccess__ack">
            <input
              type="checkbox"
              className="xl-fullaccess__checkbox"
              checked={acknowledged}
              onChange={(event) => setAcknowledged(event.target.checked)}
            />
            <span>我已了解风险，并愿意继续</span>
          </label>
        </div>

        <footer className="xl-fullaccess__footer">
          {/* 安全默认：初始焦点落在「取消」（由 effect 延后一帧聚焦） */}
          <Button onClick={() => settle(false)}>取消</Button>
          <Button
            variant="danger"
            disabled={!acknowledged}
            onClick={() => settle(true)}
          >
            确认开启
          </Button>
        </footer>
      </motion.div>
    </motion.div>
  );
}
