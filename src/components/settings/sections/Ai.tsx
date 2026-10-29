import { useChatStore } from "../../../stores/chatStore";
import { Select } from "../../ui";
import type { SectionProps } from "../types";
import { Row, Section } from "./Section";

/** AI：默认模型与智能体（影响新会话的初始选择） */
export function AiSection({ draft, update }: SectionProps) {
  const models = useChatStore((state) => state.models);
  const agents = useChatStore((state) => state.agents);

  return (
    <Section
      title="AI 助手"
      description="默认值只影响新会话；已打开的会话保留原有模型与智能体。"
    >
      <Row label="默认模型" hint="OpenAI 兼容协议，可切换多家供应商">
        <Select
          value={draft.modelId}
          options={models.map((model) => ({
            value: model.id,
            label: model.label,
            badge: model.badge,
            description: `${model.provider} · ${model.contextK}K 上下文`,
          }))}
          onChange={(modelId) => update({ modelId })}
          ariaLabel="默认模型"
          size="sm"
          menuWidth={280}
        />
      </Row>

      <Row label="默认智能体" hint="决定回答风格与工具使用偏好">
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

      <p className="xl-settings-hint">
        模型列表与生成能力由 Mock 提供，接入 Java 服务后改由服务端下发。
      </p>
    </Section>
  );
}
