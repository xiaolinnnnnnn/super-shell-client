import { useChatStore } from "../../stores/chatStore";
import { Select } from "../ui";

/** Composer 工具行：模型选择 */
export function ModelPicker() {
  const models = useChatStore((state) => state.models);
  const modelId = useChatStore((state) => state.modelId);
  const loading = useChatStore((state) => state.loading);
  const setModel = useChatStore((state) => state.setModel);

  return (
    <Select
      compact
      size="sm"
      ariaLabel="选择模型"
      value={modelId}
      loading={loading && models.length === 0}
      menuWidth={256}
      placeholder="模型"
      options={models.map((model) => ({
        value: model.id,
        label: model.label,
        description: `${model.provider} · ${model.contextK}K 上下文`,
        badge: model.badge,
        icon: "chip",
      }))}
      onChange={setModel}
    />
  );
}
