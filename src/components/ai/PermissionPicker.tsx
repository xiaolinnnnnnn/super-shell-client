import { PERMISSION_MODES, type PermissionMode } from "../../types/approval";
import { useApprovalStore } from "../../stores/approvalStore";
import { toast } from "../../stores/toastStore";
import { Select } from "../ui";

const MODE_ICON: Record<PermissionMode, string> = {
  manual: "shield",
  auto: "zap",
  full: "unlock",
  custom: "settings-gear",
};

/** Composer 工具行：权限模式（手动 / 自动 / 完全访问 / 自定义） */
export function PermissionPicker() {
  const mode = useApprovalStore((state) => state.mode);
  const setMode = useApprovalStore((state) => state.setMode);

  return (
    <Select
      compact
      size="sm"
      ariaLabel="权限模式"
      value={mode}
      menuWidth={264}
      options={PERMISSION_MODES.map((item) => ({
        value: item.id,
        label: item.label,
        description: item.description,
        icon: MODE_ICON[item.id],
      }))}
      onChange={(value) => {
        const next = value as PermissionMode;
        setMode(next);
        if (next === "full") {
          toast.warning(
            "已切换到完全访问",
            "AI 将直接执行命令，不再逐条询问。高风险命令仍需确认。",
          );
        }
      }}
    />
  );
}
