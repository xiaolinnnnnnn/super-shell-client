import { create } from "zustand";
import { persist } from "zustand/middleware";
import { dualPersistStorage } from "../utils/dualCache";
import type {
  ApprovalDecision,
  ApprovalRequest,
  PermissionMode,
  PermissionRule,
} from "../types/approval";
import { api } from "../services/api";

export type RuleAction = "allow" | "ask" | "deny";

interface ApprovalState {
  mode: PermissionMode;
  rules: PermissionRule[];
  pending: ApprovalRequest[];
  decisions: Record<string, ApprovalDecision>;
  history: ApprovalRequest[];

  setMode: (mode: PermissionMode) => void;
  setRules: (rules: PermissionRule[]) => void;
  addRule: (rule: Omit<PermissionRule, "id">) => void;
  removeRule: (id: string) => void;
  enqueue: (request: ApprovalRequest) => void;
  decide: (id: string, decision: "approved" | "rejected") => Promise<void>;
  /** 自动放行后的撤销窗口内撤回：状态回到 rejected，并停止执行反馈流 */
  revert: (id: string) => boolean;
}

/** 高风险命令任何模式都强制人工确认 */
const HIGH_RISK_PATTERN =
  /(rm\s+-rf|mkfs|dd\s+if=|shutdown|reboot|:\(\)\s*\{|>\s*\/etc\/)/;

export function matchesRule(command: string, rule: PermissionRule): boolean {
  if (rule.match === "prefix") return command.trim().startsWith(rule.pattern);
  try {
    return new RegExp(rule.pattern).test(command);
  } catch {
    return false;
  }
}

export function resolveAction(
  request: ApprovalRequest,
  mode: PermissionMode,
  rules: PermissionRule[],
): RuleAction {
  if (request.risk === "high" || HIGH_RISK_PATTERN.test(request.command)) {
    return "ask";
  }
  if (mode === "manual") return "ask";
  if (mode === "full") return "allow";
  // auto：仍显示卡片，由卡片 1.2s 倒计时后自动放行（高风险除外）
  if (mode === "auto") return "ask";
  // custom：按顺序匹配，未命中默认询问
  for (const rule of rules) {
    if (matchesRule(request.command, rule)) return rule.action;
  }
  return "ask";
}

const DEFAULT_RULES: PermissionRule[] = [
  {
    id: "rule-1",
    match: "prefix",
    pattern: "systemctl status",
    action: "allow",
  },
  {
    id: "rule-2",
    match: "prefix",
    pattern: "rm -rf",
    action: "deny",
  },
];

const PERMISSION_MODE_VALUES: PermissionMode[] = [
  "manual",
  "auto",
  "full",
  "custom",
];

function isPermissionMode(value: unknown): value is PermissionMode {
  return PERMISSION_MODE_VALUES.includes(value as PermissionMode);
}

function isPermissionRule(value: unknown): value is PermissionRule {
  if (!value || typeof value !== "object") return false;
  const rule = value as Record<string, unknown>;
  return (
    typeof rule.id === "string" &&
    (rule.match === "prefix" || rule.match === "regex") &&
    typeof rule.pattern === "string" &&
    (rule.action === "allow" ||
      rule.action === "ask" ||
      rule.action === "deny")
  );
}

export const useApprovalStore = create<ApprovalState>()(
  persist(
    (set, get) => ({
  mode: "manual",
  rules: DEFAULT_RULES,
  pending: [],
  decisions: {},
  history: [],

  setMode: (mode) => set({ mode }),
  setRules: (rules) => set({ rules }),

  addRule: (rule) =>
    set({
      rules: [...get().rules, { ...rule, id: `rule-${crypto.randomUUID()}` }],
    }),

  removeRule: (id) =>
    set({ rules: get().rules.filter((rule) => rule.id !== id) }),

  enqueue: (request) => {
    const { mode, rules } = get();
    const action = resolveAction(request, mode, rules);
    if (action === "allow") {
      set({
        decisions: { ...get().decisions, [request.id]: "approved" },
        history: [...get().history, { ...request, decision: "approved" }],
      });
      void api.decideApproval(request.id, "approved");
      return;
    }
    if (action === "deny") {
      set({
        decisions: { ...get().decisions, [request.id]: "rejected" },
        history: [...get().history, { ...request, decision: "rejected" }],
      });
      void api.decideApproval(request.id, "rejected");
      return;
    }
    set({ pending: [...get().pending, request] });
  },

  decide: async (id, decision) => {
    const request = get().pending.find((item) => item.id === id);
    if (!request) return;
    set({
      pending: get().pending.filter((item) => item.id !== id),
      decisions: { ...get().decisions, [id]: decision },
      history: [
        ...get().history,
        { ...request, decision, decidedAt: new Date().toISOString() },
      ],
    });
    await api.decideApproval(id, decision);
  },

  revert: (id) => {
    const record = get().history.find((item) => item.id === id);
    if (!record || record.decision !== "approved") return false;
    set({
      decisions: { ...get().decisions, [id]: "rejected" },
      history: get().history.map((item) =>
        item.id === id
          ? {
            ...item,
            decision: "rejected",
            revertedAt: new Date().toISOString(),
          }
          : item,
      ),
    });
    // 停止该会话仍在输出的执行反馈，避免与撤销结果矛盾
    void api.stopGeneration(record.sessionId);
    void api.decideApproval(id, "rejected");
    return true;
  },
    }),
    {
      name: "xl.approval.v1",
      version: 1,
      storage: dualPersistStorage as never,
      partialize: (state) => ({ mode: state.mode, rules: state.rules }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<
          Pick<ApprovalState, "mode" | "rules">
        >;
        return {
          ...current,
          mode: isPermissionMode(saved.mode) ? saved.mode : current.mode,
          rules: Array.isArray(saved.rules)
            ? saved.rules.filter(isPermissionRule)
            : current.rules,
        };
      },
    },
  ),
);
