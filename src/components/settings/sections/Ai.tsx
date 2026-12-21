import { useState } from "react";
import type { ModelInfo } from "../../../types/ai";
import { api } from "../../../services/api";
import { useChatStore } from "../../../stores/chatStore";
import { toast } from "../../../stores/toastStore";
import { useUiStore } from "../../../stores/uiStore";
import { cn } from "../../../utils/cn";
import { userFacingMessage } from "../../../utils/userMessage";
import { ModelConfigDialog } from "../../ai/ModelConfigDialog";
import { Button, IconButton, Select } from "../../ui";
import { Icon } from "../../ui/Icon";
import type { SectionProps } from "../types";
import { Row, Section } from "./Section";
import "./AiSection.css";

interface ModelDialogState {
  open: boolean;
  model: ModelInfo | null;
}

/** AI：自定义模型配置 + 默认智能体 */
export function AiSection({ draft, update }: SectionProps) {
  const models = useChatStore((state) => state.models);
  const agents = useChatStore((state) => state.agents);
  const activeModelId = useChatStore((state) => state.modelId);
  const setModel = useChatStore((state) => state.setModel);
  const [dialog, setDialog] = useState<ModelDialogState>({
    open: false,
    model: null,
  });

  const syncDraftModel = () => {
    update({ modelId: useChatStore.getState().modelId });
  };

  const chooseModel = async (model: ModelInfo) => {
    update({ modelId: model.id });
    await setModel(model.id);
    syncDraftModel();
  };

  const confirmDelete = (model: ModelInfo) => {
    const isActive = model.id === activeModelId;
    useUiStore.getState().requestConfirm({
      title: "删除模型配置",
      message: isActive
        ? `确定删除「${model.label}」吗？当前对话会自动切换到其他可用模型（没有其他模型时需要重新添加）。`
        : `确定删除「${model.label}」吗？删除后无法恢复。`,
      confirmLabel: "删除",
      cancelLabel: "取消",
      tone: "danger",
      onConfirm: () => {
        void (async () => {
          try {
            await api.deleteModel(model.id);
            toast.success("模型已删除", model.label);
            await useChatStore.getState().refreshCatalog();
            syncDraftModel();
          } catch (error) {
            toast.error(
              "删除模型失败",
              userFacingMessage(
                error instanceof Error ? error.message : "",
                "请稍后重试",
              ),
            );
          }
        })();
      },
    });
  };

  const handleSaved = async (saved: ModelInfo, creating: boolean) => {
    const store = useChatStore.getState();
    await store.refreshCatalog();
    /* 新建后自动切换为当前模型；编辑则保持原有绑定 */
    if (creating) await store.setModel(saved.id);
    syncDraftModel();
  };

  return (
    <Section title="AI 助手">
      <div className="xl-settings-models">
        <header className="xl-settings-models__head">
          <div className="xl-settings-models__heading">
            <span className="xl-settings-models__title">模型配置</span>
            <p className="xl-settings-models__desc">
              支持任意兼容 OpenAI 协议的服务
            </p>
          </div>
          <Button
            size="sm"
            icon="add"
            onClick={() => setDialog({ open: true, model: null })}
          >
            添加模型
          </Button>
        </header>

        {models.length === 0 ? (
          <div className="xl-settings-models__empty">
            <span className="xl-settings-models__empty-icon" aria-hidden>
              <Icon name="chip" />
            </span>
            <p className="xl-settings-models__empty-title">尚未添加模型</p>
          </div>
        ) : (
          <ul className="xl-settings-models__list" aria-label="模型配置列表">
            {models.map((model) => {
              const active = model.id === activeModelId;
              return (
                <li
                  key={model.id}
                  className={cn("xl-settings-model", active && "is-active")}
                >
                  <div className="xl-settings-model__main">
                    <div className="xl-settings-model__title">
                      <span className="xl-settings-model__name">
                        {model.label}
                      </span>
                      {active && (
                        <span className="xl-badge xl-badge--accent">
                          当前使用
                        </span>
                      )}
                    </div>
                    <p className="xl-settings-model__meta">
                      {model.modelName}
                      {model.provider ? ` · ${model.provider}` : ""}
                      {model.apiKeyMasked ? ` · ${model.apiKeyMasked}` : ""}
                    </p>
                  </div>
                  <div className="xl-settings-model__actions">
                    {!active && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => void chooseModel(model)}
                      >
                        设为当前
                      </Button>
                    )}
                    <IconButton
                      icon="edit"
                      label={`编辑 ${model.label}`}
                      onClick={() => setDialog({ open: true, model })}
                    />
                    <IconButton
                      icon="trash"
                      label={`删除 ${model.label}`}
                      danger
                      onClick={() => confirmDelete(model)}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="xl-settings-ai__agents">
        <Row label="默认智能体">
          <Select
            value={draft.agentId}
            options={agents.map((agent) => ({
              value: agent.id,
              label: agent.label,
              icon: agent.icon,
              description: agent.description,
            }))}
            onChange={(agentId) => update({ agentId })}
            ariaLabel="默认智能体"
            size="sm"
            menuWidth={300}
          />
        </Row>
      </div>

      {dialog.open && (
        <ModelConfigDialog
          model={dialog.model}
          onClose={() => setDialog({ open: false, model: null })}
          onSaved={(saved) => handleSaved(saved, dialog.model === null)}
        />
      )}
    </Section>
  );
}
