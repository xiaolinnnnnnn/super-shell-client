import { Icon } from "../ui/Icon";
import { useEffect, useMemo, useRef, useState } from "react";
import { useServerStore } from "../../stores/serverStore";
import { useUiStore } from "../../stores/uiStore";
import { SERVER_COLORS, SERVER_GROUPS } from "../../types/server";
import type { ServerDraft, ServerGroup } from "../../types/server";
import { Button, IconButton, Input, Select, TextArea } from "../ui";
import type { SelectOption } from "../ui";
import { AuthFields } from "./AuthFields";
import { cn } from "../../utils/cn";
import { hasErrors, validateServerDraft } from "../../utils/validate";
import { userFacingMessage } from "../../utils/userMessage";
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
  const canSave = !hasErrors(validateServerDraft(draft));
  /* 高级连接参数默认折叠：绝大多数人只填地址 + 账号 */
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const patch = (next: Partial<ServerDraft>) => updateDraft(next);

  /**
   * 失焦校验：只在"这个字段已经有内容"时才跑。
   * 新建时名称框自动聚焦，用户点「高级设置」会触发失焦；若对空字段也校验，
   * 错误提示会把下面的内容整体下推几十像素，鼠标松手就落在别的元素上
   * （表现为"点高级设置没反应"）。必填校验留到点保存时再做。
   */
  const validateFilled = (value: string) => {
    if (value.trim()) validate();
  };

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
              onBlur={() => validateFilled(draft.name)}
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
                onBlur={() => validateFilled(draft.host)}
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
                onBlur={() => validateFilled(draft.port)}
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
              onBlur={() => validateFilled(draft.username)}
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

          {/* ---------- 高级设置（默认折叠，二级标题直接铺在表单上） ---------- */}
          <section className="xl-form-section">
            <button
              type="button"
              className="xl-form-section__head"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((open) => !open)}
            >
              <Icon
                name={advancedOpen ? "chevron-down" : "chevron-right"}
              />
              <span className="xl-form-section__title">高级设置</span>
              <span className="xl-form-section__hint">
                超时 · 保活 · 启动命令 · 压缩 · 主机密钥
              </span>
            </button>

            <div className="xl-form-section__body" hidden={!advancedOpen}>
              <div className="xl-field-row">
                <div className="xl-field xl-field--grow">
                  <label className="xl-field__label" htmlFor="server-timeout">
                    连接超时
                  </label>
                  <Input
                    id="server-timeout"
                    value={draft.connectTimeout}
                    mono
                    inputMode="numeric"
                    suffix="秒"
                    placeholder="15"
                    onChange={(event) =>
                      patch({ connectTimeout: event.target.value })
                    }
                  />
                </div>
                <div className="xl-field xl-field--grow">
                  <label className="xl-field__label" htmlFor="server-keepalive">
                    保活间隔
                  </label>
                  <Input
                    id="server-keepalive"
                    value={draft.keepaliveInterval}
                    mono
                    inputMode="numeric"
                    suffix="秒"
                    placeholder="10"
                    onChange={(event) =>
                      patch({ keepaliveInterval: event.target.value })
                    }
                  />
                </div>
              </div>

              <div className="xl-field">
                <label className="xl-field__label" htmlFor="server-startup">
                  登录后执行
                </label>
                <Input
                  id="server-startup"
                  value={draft.startupCommand}
                  mono
                  placeholder="例如 cd /var/www && ls"
                  onChange={(event) =>
                    patch({ startupCommand: event.target.value })
                  }
                />
                <p className="xl-field__hint">
                  连接建立后自动发送，不等待输出。
                </p>
              </div>

              <label className="xl-switch-row">
                <span>
                  <strong>压缩传输</strong>
                  <small>弱网环境下更快，CPU 占用略高</small>
                </span>
                <input
                  type="checkbox"
                  className="xl-switch--native"
                  checked={draft.compression}
                  onChange={(event) =>
                    patch({ compression: event.target.checked })
                  }
                />
              </label>

              <label className="xl-switch-row">
                <span>
                  <strong>严格校验主机密钥</strong>
                  <small>首次连接的新主机默认会被拒绝，请先确认信任该主机后再连接</small>
                </span>
                <input
                  type="checkbox"
                  className="xl-switch--native"
                  checked={draft.strictHostKeyCheck}
                  onChange={(event) =>
                    patch({ strictHostKeyCheck: event.target.checked })
                  }
                />
              </label>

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
            </div>
          </section>

          {probe && (
            <p
              className={cn(
                "xl-serverform__probe",
                probe.ok ? "is-ok" : "is-fail",
              )}
              role="status"
            >
              <Icon name={probe.ok ? "pass" : "error"} />
              {probe.ok
                ? `连接成功 · ${probe.latencyMs}ms`
                : userFacingMessage(
                    probe.message,
                    "连接失败，请检查主机地址、端口和认证信息",
                  )}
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
              disabled={!canSave}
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
