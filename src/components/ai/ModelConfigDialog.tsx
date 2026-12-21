import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { ModelInfo } from "../../types/ai";
import { api } from "../../services/api";
import { toast } from "../../stores/toastStore";
import { useUiStore } from "../../stores/uiStore";
import { cn } from "../../utils/cn";
import {
  hasModelErrors,
  validateModelDraft,
  type ModelDraft,
  type ModelDraftErrors,
} from "../../utils/modelConfig";
import { userFacingMessage } from "../../utils/userMessage";
import { Button, IconButton, Input, Select, type SelectOption } from "../ui";
import { Icon } from "../ui/Icon";
import "../sidebar/ServerForm.css";
import "./ModelConfigDialog.css";

const EFFORT_OPTIONS: SelectOption[] = [
  { value: "", label: "默认" },
  { value: "minimal", label: "minimal" },
  { value: "low", label: "low" },
  { value: "medium", label: "medium" },
  { value: "high", label: "high" },
];

const FIELD_IDS: Record<keyof ModelDraft, string> = {
  name: "model-name",
  baseUrl: "model-base-url",
  apiKey: "model-api-key",
  modelName: "model-model-name",
  completionsPath: "model-path",
  reasoningEffort: "model-effort",
};

interface ModelConfigDialogProps {
  /** 传入表示编辑，不传 / null 表示新增 */
  model?: ModelInfo | null;
  onClose: () => void;
  onSaved?: (saved: ModelInfo) => void | Promise<void>;
}

/**
 * 模型配置模态弹窗（新增 / 编辑共用）。
 *
 * <p>结构、字段排版、错误提示与「新建连接」弹窗保持一致：
 * 标题栏 + 可滚动表单 + 左「测试连接」/ 右「取消 / 保存」页脚。
 */
export function ModelConfigDialog({
  model = null,
  onClose,
  onSaved,
}: ModelConfigDialogProps) {
  const editing = Boolean(model?.id);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const savedRef = useRef(false);
  const closeRef = useRef<() => void>(() => undefined);

  const [name, setName] = useState(model?.label ?? "");
  const [baseUrl, setBaseUrl] = useState(model?.baseUrl ?? "");
  const [apiKey, setApiKey] = useState("");
  const [modelName, setModelName] = useState(model?.modelName ?? "");
  const [completionsPath, setCompletionsPath] = useState(model?.completionsPath ?? "");
  const [reasoningEffort, setReasoningEffort] = useState(model?.reasoningEffort ?? "");

  const [errors, setErrors] = useState<ModelDraftErrors>({});
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [probe, setProbe] = useState<{ ok: boolean; message: string } | null>(null);

  const draft = useMemo<ModelDraft>(
    () => ({
      name,
      baseUrl,
      apiKey,
      modelName,
      completionsPath,
      reasoningEffort,
    }),
    [name, baseUrl, apiKey, modelName, completionsPath, reasoningEffort],
  );

  const patch = (field: keyof ModelDraft, value: string) => {
    switch (field) {
      case "name":
        setName(value);
        break;
      case "baseUrl":
        setBaseUrl(value);
        break;
      case "apiKey":
        setApiKey(value);
        break;
      case "modelName":
        setModelName(value);
        break;
      case "completionsPath":
        setCompletionsPath(value);
        break;
      case "reasoningEffort":
        setReasoningEffort(value);
        break;
    }
    setTouched(true);
    setProbe(null);
    setErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const focusField = (field: keyof ModelDraft) => {
    document.getElementById(FIELD_IDS[field])?.focus();
  };

  /** 失焦校验只在已有内容时触发，避免空必填项把布局顶开 */
  const validateOnBlur = (field: keyof ModelDraft) => {
    const value = draft[field].trim();
    if (!value) return;
    const next = validateModelDraft(draft, { editing });
    setErrors((prev) => {
      const merged = { ...prev };
      if (next[field]) merged[field] = next[field] as string;
      else delete merged[field];
      return merged;
    });
  };

  const requestClose = () => {
    if (saving) return;
    if (!touched || savedRef.current) {
      onClose();
      return;
    }
    useUiStore.getState().requestConfirm({
      title: "放弃未保存的修改",
      message: editing
        ? "当前模型配置有未保存的改动，离开后将丢失。"
        : "新建的模型配置尚未保存，离开后将丢失已填写的内容。",
      confirmLabel: "放弃修改",
      cancelLabel: "继续编辑",
      tone: "danger",
      onConfirm: onClose,
    });
  };
  closeRef.current = requestClose;

  useEffect(() => {
    triggerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;

    const onKeyDown = (event: KeyboardEvent) => {
      /* 确认框弹出时交给确认框处理；下拉弹层内的 Esc 交给 Select 自己收起 */
      if (useUiStore.getState().confirm) return;
      const target = event.target as Element | null;
      if (event.key === "Escape") {
        if (target?.closest?.(".xl-select__popup")) return;
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const nodes = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), [role="combobox"]:not(:disabled)',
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

    /* 捕获阶段：只关闭这一层，不连带关闭身后的设置对话框 */
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (triggerRef.current && document.contains(triggerRef.current)) {
        triggerRef.current.focus();
      }
    };
  }, []);

  const toggleShowKey = async () => {
    if (revealing) return;
    if (showKey) {
      setShowKey(false);
      return;
    }
    if (editing && !apiKey && model?.id) {
      setRevealing(true);
      try {
        const key = await api.revealModelKey(model.id);
        if (key) setApiKey(key);
        setShowKey(true);
      } catch (error) {
        setProbe({
          ok: false,
          message: userFacingMessage(
            error instanceof Error ? error.message : "",
            "无法查看已保存的密钥，可直接输入新密钥替换",
          ),
        });
      } finally {
        setRevealing(false);
      }
      return;
    }
    setShowKey(true);
  };

  const test = async () => {
    if (testing || saving) return;
    const next = validateModelDraft(draft, { editing, requireName: false });
    setErrors(next);
    const firstInvalid = (["baseUrl", "modelName", "apiKey"] as const).find(
      (field) => next[field],
    );
    if (firstInvalid) {
      focusField(firstInvalid);
      return;
    }
    setTesting(true);
    setProbe(null);
    try {
      const result = await api.testModel({
        id: model?.id,
        name: draft.name.trim() || model?.label || "test",
        baseUrl: draft.baseUrl.trim(),
        apiKey: draft.apiKey.trim() || undefined,
        modelName: draft.modelName.trim(),
        completionsPath: draft.completionsPath.trim() || undefined,
        reasoningEffort: draft.reasoningEffort || undefined,
      });
      setProbe({ ok: true, message: `连接成功 · ${result.latencyMs}ms` });
    } catch (error) {
      setProbe({
        ok: false,
        message: userFacingMessage(
          error instanceof Error ? error.message : "",
          "模型连接测试失败，请检查接口地址、密钥与模型名称是否正确",
        ),
      });
    } finally {
      setTesting(false);
    }
  };

  const submit = async () => {
    if (saving || testing) return;
    const next = validateModelDraft(draft, { editing });
    setErrors(next);
    if (hasModelErrors(next)) {
      const firstInvalid = (["name", "baseUrl", "apiKey", "modelName"] as const).find(
        (field) => next[field],
      );
      if (firstInvalid) focusField(firstInvalid);
      return;
    }
    setSaving(true);
    setProbe(null);
    let saved: ModelInfo;
    try {
      saved = await api.saveModel({
        id: model?.id,
        name: draft.name.trim(),
        baseUrl: draft.baseUrl.trim(),
        /* 编辑时留空：后端沿用已保存的密钥 */
        apiKey: draft.apiKey.trim() || undefined,
        modelName: draft.modelName.trim(),
        completionsPath: draft.completionsPath.trim() || undefined,
        reasoningEffort: draft.reasoningEffort || undefined,
      });
    } catch (error) {
      setProbe({
        ok: false,
        message: userFacingMessage(
          error instanceof Error ? error.message : "",
          "保存模型配置失败，请稍后重试",
        ),
      });
      setSaving(false);
      return;
    }
    savedRef.current = true;
    toast.success(editing ? "模型已更新" : "模型已添加", saved.label);
    try {
      await onSaved?.(saved);
    } catch {
      /* 列表刷新失败不阻塞保存结果：下次刷新会以服务端为准 */
    }
    onClose();
  };

  return createPortal(
    <div className="xl-backdrop xl-modelform-backdrop">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xl-modelform-title"
        className="xl-serverform xl-modelform"
        tabIndex={-1}
      >
        <header className="xl-serverform__header">
          <h2 id="xl-modelform-title" className="xl-serverform__title">
            {editing ? "编辑模型" : "添加模型"}
          </h2>
          <IconButton icon="close" label="关闭" onClick={requestClose} />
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
            <label className="xl-field__label" htmlFor="model-name">
              配置名称 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="model-name"
              value={name}
              placeholder="例如：DeepSeek"
              invalid={Boolean(errors.name)}
              autoFocus={!editing}
              onChange={(event) => patch("name", event.target.value)}
              onBlur={() => validateOnBlur("name")}
            />
            {errors.name && <p className="xl-field__error">{errors.name}</p>}
          </div>

          <div className="xl-field">
            <label className="xl-field__label" htmlFor="model-base-url">
              API 地址 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="model-base-url"
              value={baseUrl}
              mono
              placeholder="https://api.deepseek.com"
              invalid={Boolean(errors.baseUrl)}
              onChange={(event) => patch("baseUrl", event.target.value)}
              onBlur={() => validateOnBlur("baseUrl")}
            />
            {errors.baseUrl && (
              <p className="xl-field__error">{errors.baseUrl}</p>
            )}
            <p className="xl-field__hint">兼容 OpenAI 协议的接口地址，末尾斜杠可省略。</p>
          </div>

          <div className="xl-field">
            <label className="xl-field__label" htmlFor="model-api-key">
              API Key {!editing && <span className="xl-field__required">*</span>}
            </label>
            <Input
              id="model-api-key"
              type={showKey ? "text" : "password"}
              value={apiKey}
              mono
              autoComplete="new-password"
              placeholder={
                editing
                  ? model?.apiKeyMasked
                    ? `已保存 ${model.apiKeyMasked}，留空表示不修改`
                    : "留空表示不修改"
                  : "sk-..."
              }
              invalid={Boolean(errors.apiKey)}
              onChange={(event) => patch("apiKey", event.target.value)}
              onBlur={() => validateOnBlur("apiKey")}
              suffix={
                <IconButton
                  icon={revealing ? "loading" : showKey ? "eye-off" : "eye"}
                  spin={revealing}
                  size={16}
                  label={showKey ? "隐藏密钥" : "显示密钥"}
                  disabled={revealing}
                  onClick={() => void toggleShowKey()}
                />
              }
            />
            {errors.apiKey && <p className="xl-field__error">{errors.apiKey}</p>}
            <p className="xl-field__hint">
              密钥加密保存在本机数据库中，界面默认隐藏显示。
            </p>
          </div>

          <div className="xl-field-row">
            <div className="xl-field xl-field--grow">
              <label className="xl-field__label" htmlFor="model-model-name">
                模型 ID <span className="xl-field__required">*</span>
              </label>
              <Input
                id="model-model-name"
                value={modelName}
                mono
                placeholder="例如：deepseek-chat"
                invalid={Boolean(errors.modelName)}
                onChange={(event) => patch("modelName", event.target.value)}
                onBlur={() => validateOnBlur("modelName")}
              />
              {errors.modelName && (
                <p className="xl-field__error">{errors.modelName}</p>
              )}
            </div>
            <div className="xl-field xl-modelform__effort">
              <label className="xl-field__label" htmlFor="model-effort">
                推理强度
              </label>
              <Select
                value={reasoningEffort}
                options={EFFORT_OPTIONS}
                ariaLabel="推理强度"
                onChange={(value) => patch("reasoningEffort", value)}
                className="xl-field__control"
              />
            </div>
          </div>

          <div className="xl-field">
            <label className="xl-field__label" htmlFor="model-path">
              补全路径
            </label>
            <Input
              id="model-path"
              value={completionsPath}
              mono
              placeholder="v1/chat/completions"
              onChange={(event) => patch("completionsPath", event.target.value)}
            />
            <p className="xl-field__hint">留空默认使用 v1/chat/completions。</p>
          </div>

          {probe && (
            <p
              className={cn(
                "xl-serverform__probe",
                probe.ok ? "is-ok" : "is-fail",
              )}
              role="status"
            >
              <Icon name={probe.ok ? "pass" : "error"} />
              {probe.message}
            </p>
          )}
        </form>

        <footer className="xl-serverform__footer">
          <Button
            onClick={() => void test()}
            loading={testing}
            disabled={saving}
            icon={testing ? undefined : "debug-start"}
          >
            {testing ? "测试中…" : "测试连接"}
          </Button>
          <div className="xl-serverform__footer-right">
            <Button onClick={requestClose} disabled={saving}>
              取消
            </Button>
            <Button
              variant="primary"
              loading={saving}
              disabled={testing}
              onClick={() => void submit()}
            >
              {saving ? "保存中…" : "保存"}
            </Button>
          </div>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
