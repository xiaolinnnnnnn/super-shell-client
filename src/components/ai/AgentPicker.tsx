import { useChatStore } from "../../stores/chatStore";
import { Select } from "../ui";

/** Composer 工具行：智能体选择 */
export function AgentPicker() {
  const agents = useChatStore((state) => state.agents);
  const agentId = useChatStore((state) => state.agentId);
  const loading = useChatStore((state) => state.loading);
  const setAgent = useChatStore((state) => state.setAgent);

  return (
    <Select
      compact
      fitContent
      size="sm"
      ariaLabel="选择智能体"
      menuPlacement="top"
      value={agentId}
      loading={loading && agents.length === 0}
      placeholder="智能体"
      options={agents.map((agent) => ({
        value: agent.id,
        label: agent.label,
        description: agent.description,
        icon: agent.icon,
      }))}
      onChange={setAgent}
    />
  );
}
