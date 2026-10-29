import { useEffect, useMemo, useRef } from "react";
import { useServerStore } from "../../stores/serverStore";
import { useUiStore } from "../../stores/uiStore";
import { SERVER_COLORS, SERVER_GROUPS } from "../../types/server";
import type { ServerDraft, ServerGroup } from "../../types/server";
import { Button, IconButton, Input, Select, TextArea } from "../ui";
import type { SelectOption } from "../ui";
import { AuthFields } from "./AuthFields";
import { cn } from "../../utils/cn";
import { hasErrors } from "../../utils/validate";
import "./ServerForm.css";

const GROUP_OPTIONS: SelectOption[] = SERVER_GROUPS.map((group) => ({
  value: group,
  label: group,
}));

export function ServerForm() {
  const draft = useServerStore((state) => state.draft);
  const errors = useServerStore((state) => state.draftErrors);
  const saving = useServerStore((state) => state.saving);
  const testing = useServerStore((state) => state.testing);
  const probe = useServerStore((state) => state.probe);
  const updateDraft = useServerStore((state) => state.updateDraft);
  const validate = useServerStore((state) => state.validate);
  const save = useServerStore((state) => state.save);
  const test = useServerStore((state) => state.test);
  const cancelForm = useServerStore((state) => state.cancelForm);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const requestConfirm = useUiStore((state) => state.requestConfirm);

  const baseline = useRef(JSON.stringify(draft));
  const dirty = useMemo(() => JSON.stringify(draft) !== baseline.current, [draft]);
  const dialogRef = useRef<HTMLDivElement>(null);

  const editing = Boolean(draft.id);

  const patch = (next: Partial<ServerDraft>) => updateDraft(next);

  const leave = () => {
    if (!dirty) {
      cancelForm();
      closeOverlay();
      return;
    }
    requestConfirm({
      title: "放弃未保存的修改",
      message: editing
        ? "当前连接有未保存的改动，离开后将丢失。"
        : "新建的连接尚未保存，离开后将丢失已填写的内容。",
      confirmLabel: "放弃修改",
      cancelLabel: "继续编辑",
      tone: "danger",
      onConfirm: () => {
        cancelForm();
        closeOverlay();
      },
    });
  };

  /* 对话框行为与设置一致：Esc 关闭（等价于点关闭按钮，脏数据先确认），
   * Tab 在对话框内循环；点遮罩空区域不再关闭窗口。 */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // 确认框弹出时 Esc 交给确认框自己处理，避免重复触发 leave
      if (useUiStore.getState().confirm) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        leave();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const nodes = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [role="combobox"]:not(:disabled)',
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

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div className="xl-backdrop xl-serverform-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xl-serverform-title"
        className="xl-serverform"
      >
        <header className="xl-serverform__header">
          <h2 id="xl-serverform-title" className="xl-serverform__title">
            {editing ? "编辑连接" : "新建连接"}
          </h2>
          <IconButton icon="close" label="关闭" onClick={leave} />
        </header>

        <form
          className="xl-serverform__body xl-scroll"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-name">
              名称 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="server-name"
              value={draft.name}
              placeholder="例如：生产 Web-01"
              invalid={Boolean(errors.name)}
              autoFocus={!editing}
              onChange={(event) => patch({ name: event.target.value })}
              onBlur={validate}
            />
            {errors.name && <p className="xl-field__error">{errors.name}</p>}
          </div>

          <div className="xl-field-row">
            <div className="xl-field xl-field--grow">
              <label className="xl-field__label" htmlFor="server-host">
                地址 <span className="xl-field__required">*</span>
              </label>
              <Input
                id="server-host"
                value={draft.host}
                mono
                placeholder="10.0.0.12 或 example.com"
                invalid={Boolean(errors.host)}
                onChange={(event) => patch({ host: event.target.value })}
                onBlur={validate}
              />
              {errors.host && <p className="xl-field__error">{errors.host}</p>}
            </div>
            <div className="xl-field xl-field--port">
              <label className="xl-field__label" htmlFor="server-port">
                端口 <span className="xl-field__required">*</span>
              </label>
              <Input
                id="server-port"
                value={draft.port}
                mono
                inputMode="numeric"
                invalid={Boolean(errors.port)}
                onChange={(event) => patch({ port: event.target.value })}
                onBlur={validate}
              />
              {errors.port && <p className="xl-field__error">{errors.port}</p>}
            </div>
          </div>

          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-username">
              用户名 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="server-username"
              value={draft.username}
              mono
              placeholder="root"
              invalid={Boolean(errors.username)}
              onChange={(event) => patch({ username: event.target.value })}
              onBlur={validate}
            />
            {errors.username && (
              <p className="xl-field__error">{errors.username}</p>
            )}
          </div>

          <AuthFields draft={draft} errors={errors} onChange={patch} />

          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-group">
              分组
            </label>
            <Select
              value={draft.group}
              options={GROUP_OPTIONS}
              ariaLabel="分组"
              onChange={(value) => patch({ group: value as ServerGroup })}
              className="xl-field__control"
            />
          </div>

          <div className="xl-field">
            <span className="xl-field__label">颜色标记</span>
            <div className="xl-swatches" role="radiogroup" aria-label="颜色标记">
              {SERVER_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={draft.color === color}
                  aria-label={`颜色 ${color}`}
                  className={cn(
                    "xl-swatch",
                    draft.color === color && "is-selected",
                  )}
                  style={{ backgroundColor: color }}
                  onClick={() => patch({ color })}
                />
              ))}
            </div>
          </div>

          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-note">
              备注
            </label>
            <TextArea
              id="server-note"
              rows={2}
              value={draft.note}
              placeholder="用途、负责人、机房位置…"
              onChange={(event) => patch({ note: event.target.value })}
            />
          </div>

          {probe && (
            <p
              className={cn(
                "xl-serverform__probe",
                probe.ok ? "is-ok" : "is-fail",
              )}
              role="status"
            >
              <i
                className={cn(
                  "codicon",
                  probe.ok ? "codicon-pass" : "codicon-error",
                )}
                aria-hidden
              />
              {probe.ok
                ? `连接成功 · ${probe.latencyMs}ms`
                : (probe.message ?? "连接失败")}
            </p>
          )}
        </form>

        <footer className="xl-serverform__footer">
          <Button
            onClick={() => void test()}
            loading={testing}
            icon={testing ? undefined : "debug-start"}
          >
            {testing ? "测试中…" : "测试连接"}
          </Button>
          <div className="xl-serverform__footer-right">
            <Button onClick={leave} disabled={saving}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={hasErrors(errors)}
              onClick={() => void save()}
            >
              {saving ? "保存中…" : "保存"}
            </Button>
          </div>
        </footer>
      </div>
    </div>
  );
}
