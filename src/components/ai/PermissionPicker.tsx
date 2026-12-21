import { PERMISSION_MODES, type PermissionMode } from "../../types/approval";
import { useApprovalStore } from "../../stores/approvalStore";
import { confirmFullAccess } from "../../stores/permissionPrompt";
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
      fitContent
      size="sm"
      ariaLabel="权限模式"
      menuPlacement="top"
      value={mode}
      options={PERMISSION_MODES.map((item) => ({
        value: item.id,
        label: item.label,
        description: item.description,
        icon: MODE_ICON[item.id],
      }))}
      onChange={(value) => {
        const next = value as PermissionMode;
        if (next === "full" && mode !== "full") {
          /* 打开完全访问前必须经过风险确认弹窗；取消则保持原模式 */
          void confirmFullAccess().then((confirmed) => {
            if (confirmed) setMode("full");
          });
          return;
        }
        setMode(next);
      }}
    />
  );
}
