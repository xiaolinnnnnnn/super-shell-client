/** AI 命令执行审批与权限策略 */

export type PermissionMode = "manual" | "auto" | "full" | "custom";

export type ApprovalDecision = "approved" | "rejected" | "expired";

export type RiskLevel = "low" | "medium" | "high";

export interface ApprovalRequest {
  id: string;
  sessionId: string;
  serverId: string;
  command: string;
  cwd: string;
  /** AI 想执行该命令的原因，用于审批时说明影响面 */
  reason: string;
  risk: RiskLevel;
  createdAt: string;
  decision?: ApprovalDecision;
  decidedAt?: string;
  /** 自动放行后在撤销窗口内被撤回的时间 */
  revertedAt?: string;
}

export interface PermissionRule {
  id: string;
  match: "prefix" | "regex";
  pattern: string;
  action: "allow" | "ask" | "deny";
}

export const PERMISSION_MODES: Array<{
  id: PermissionMode;
  label: string;
  description: string;
}> = [
    {
      id: "manual",
      label: "手动审批",
      description: "每条命令执行前都需要你确认",
    },
    {
      id: "auto",
      label: "自动审批",
      description: "卡片 1.2 秒后自动执行，可取消",
    },
    {
      id: "full",
      label: "完全访问",
      description: "AI 直接执行命令，不再询问",
    },
    {
      id: "custom",
      label: "自定义",
      description: "按规则匹配：允许 / 询问 / 禁止",
    },
  ];
