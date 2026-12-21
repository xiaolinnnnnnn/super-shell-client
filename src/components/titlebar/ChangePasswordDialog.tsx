import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useAuthStore } from "../../stores/authStore";
import { toast } from "../../stores/toastStore";
import { useUiStore } from "../../stores/uiStore";
import { userFacingMessage } from "../../utils/userMessage";
import { Button, IconButton, Input } from "../ui";
import "../sidebar/ServerForm.css";
import "./ChangePasswordDialog.css";

interface FieldErrors {
  oldPassword?: string;
  newPassword?: string;
  confirmPassword?: string;
}

function validatePassword(value: string): string {
  if (!value) return "请输入新密码";
  if (value.length < 6 || value.length > 18) return "密码需要 6~18 位";
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) {
    return "密码必须同时包含字母和数字";
  }
  return "";
}

/**
 * 修改密码弹窗（标题栏账号菜单入口）。
 * 改密成功后端会注销全部登录态，这里清理本地会话并回到登录页。
 */
export function ChangePasswordDialog({ onClose }: { onClose: () => void }) {
  const changePassword = useAuthStore((state) => state.changePassword);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<() => void>(onClose);
  closeRef.current = onClose;
  const submittingRef = useRef(false);

  const [oldPassword, setOldPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  submittingRef.current = submitting;

  const clearError = (field: keyof FieldErrors) => {
    setFormError("");
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  useEffect(() => {
    triggerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const onKeyDown = (event: KeyboardEvent) => {
      if (useUiStore.getState().confirm) return;
      const target = event.target as Element | null;
      if (event.key === "Escape") {
        if (target?.closest?.(".xl-select__popup")) return;
        event.preventDefault();
        event.stopPropagation();
        if (!submittingRef.current) closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const nodes = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled)',
        ),
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (triggerRef.current && document.contains(triggerRef.current)) {
        triggerRef.current.focus();
      }
    };
  }, []);

  const submit = async () => {
    if (submitting) return;
    const next: FieldErrors = {};
    if (!oldPassword) next.oldPassword = "请输入当前密码";
    const newError = validatePassword(newPassword);
    if (newError) {
      next.newPassword = newError;
    } else if (oldPassword && newPassword === oldPassword) {
      next.newPassword = "新密码不能与当前密码相同";
    }
    if (!confirmPassword) {
      next.confirmPassword = "请再次输入新密码";
    } else if (confirmPassword !== newPassword) {
      next.confirmPassword = "两次输入的密码不一致";
    }
    setErrors(next);
    setFormError("");
    const firstInvalid = (["oldPassword", "newPassword", "confirmPassword"] as const).find(
      (field) => next[field],
    );
    if (firstInvalid) {
      document.getElementById(`password-${firstInvalid}`)?.focus();
      return;
    }
    setSubmitting(true);
    try {
      await changePassword({ oldPassword, newPassword });
    } catch (error) {
      const raw = error instanceof Error ? error.message : "";
      const message = userFacingMessage(raw, "修改密码失败，请稍后重试");
      setFormError(
        /用户名或密码错误|密码不正确/.test(message)
          ? "当前密码不正确，请重新输入"
          : message,
      );
      setSubmitting(false);
      return;
    }
    toast.success("密码已修改", "请使用新密码重新登录");
    onClose();
    /* 与退出登录一致：清理上一个账号留在内存里的终端 / 会话 / 模型目录 */
    window.setTimeout(() => window.location.reload(), 1500);
  };

  return createPortal(
    <div className="xl-backdrop xl-password-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xl-password-title"
        className="xl-serverform xl-passwordform"
        tabIndex={-1}
      >
        <header className="xl-serverform__header">
          <h2 id="xl-password-title" className="xl-serverform__title">
            修改密码
          </h2>
          <IconButton
            icon="close"
            label="关闭"
            disabled={submitting}
            onClick={onClose}
          />
        </header>

        <form
          className="xl-serverform__body xl-scroll"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          noValidate
        >
          <div className="xl-field">
            <label className="xl-field__label" htmlFor="password-oldPassword">
              当前密码 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="password-oldPassword"
              type="password"
              value={oldPassword}
              autoComplete="current-password"
              autoFocus
              placeholder="输入当前密码"
              invalid={Boolean(errors.oldPassword)}
              onChange={(event) => {
                setOldPassword(event.target.value);
                clearError("oldPassword");
              }}
            />
            {errors.oldPassword && (
              <p className="xl-field__error">{errors.oldPassword}</p>
            )}
          </div>

          <div className="xl-field">
            <label className="xl-field__label" htmlFor="password-newPassword">
              新密码 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="password-newPassword"
              type="password"
              value={newPassword}
              autoComplete="new-password"
              placeholder="6~18 位，包含字母和数字"
              invalid={Boolean(errors.newPassword)}
              onChange={(event) => {
                setNewPassword(event.target.value);
                clearError("newPassword");
              }}
            />
            {errors.newPassword && (
              <p className="xl-field__error">{errors.newPassword}</p>
            )}
            <p className="xl-field__hint">
              修改后官网账号与本地应用统一生效，需要使用新密码重新登录。
            </p>
          </div>

          <div className="xl-field">
            <label
              className="xl-field__label"
              htmlFor="password-confirmPassword"
            >
              确认新密码 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="password-confirmPassword"
              type="password"
              value={confirmPassword}
              autoComplete="new-password"
              placeholder="再次输入新密码"
              invalid={Boolean(errors.confirmPassword)}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                clearError("confirmPassword");
              }}
            />
            {errors.confirmPassword && (
              <p className="xl-field__error">{errors.confirmPassword}</p>
            )}
          </div>

          {formError && (
            <p className="xl-serverform__probe is-fail" role="alert">
              {formError}
            </p>
          )}
        </form>

        <footer className="xl-serverform__footer">
          <div className="xl-serverform__footer-right">
            <Button onClick={onClose} disabled={submitting}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              onClick={() => void submit()}
            >
              {submitting ? "提交中…" : "确认修改"}
            </Button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
