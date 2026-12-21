import { useId } from "react";
import { PERMISSION_MODES, type PermissionRule } from "../../../types/approval";
import { confirmFullAccess } from "../../../stores/permissionPrompt";
import { cn } from "../../../utils/cn";
import { Button, IconButton, Input, Select } from "../../ui";
import type { SectionProps } from "../types";
import { Section } from "./Section";

const MATCH_OPTIONS = [
  { value: "prefix", label: "前缀匹配" },
  { value: "regex", label: "正则匹配" },
];

const ACTION_OPTIONS = [
  { value: "allow", label: "允许" },
  { value: "ask", label: "询问" },
  { value: "deny", label: "禁止" },
];

function isInvalidRule(rule: PermissionRule): boolean {
  // 空规则提交时会被忽略，不标红；只有正则语法错误才算无效
  if (!rule.pattern.trim()) return false;
  if (rule.match !== "regex") return false;
  try {
    new RegExp(rule.pattern);
    return false;
  } catch {
    return true;
  }
}

/** 权限规则：模式选择 + 自定义规则表 */
export function PermissionsSection({ draft, update }: SectionProps) {
  const groupId = useId();

  const patchRule = (id: string, patch: Partial<PermissionRule>) =>
    update({
      rules: draft.rules.map((rule) =>
        rule.id === id ? { ...rule, ...patch } : rule,
      ),
    });

  const removeRule = (id: string) =>
    update({ rules: draft.rules.filter((rule) => rule.id !== id) });

  const addRule = () =>
    update({
      rules: [
        ...draft.rules,
        {
          id: `rule-${crypto.randomUUID()}`,
          match: "prefix",
          pattern: "",
          action: "ask",
        },
      ],
    });

  const custom = draft.permissionMode === "custom";

  return (
    <>
      <Section
        title="权限模式"
        description="高风险命令（如 rm -rf、mkfs）在任何模式下都强制人工确认。"
      >
        <div
          className="xl-settings-modes"
          role="radiogroup"
          aria-labelledby={groupId}
        >
          <span id={groupId} className="xl-sr-only">
            AI 命令执行权限模式
          </span>
          {PERMISSION_MODES.map((mode) => {
            const checked = draft.permissionMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                role="radio"
                aria-checked={checked}
                className={cn(
                  "xl-settings-mode",
                  checked && "is-checked",
                  mode.id === "full" && "is-danger",
                )}
                onClick={() => {
                  if (mode.id === "full" && draft.permissionMode !== "full") {
                    /* 与 Composer 选择器一致：点选即弹风险确认，取消则保持原选项 */
                    void confirmFullAccess().then((confirmed) => {
                      if (confirmed) update({ permissionMode: "full" });
                    });
                    return;
                  }
                  update({ permissionMode: mode.id });
                }}
              >
                <span className="xl-settings-mode__radio" aria-hidden />
                <span className="xl-settings-mode__text">
                  <span className="xl-settings-mode__label">{mode.label}</span>
                  <span className="xl-settings-mode__desc">
                    {mode.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
        {custom && (
          <p className="xl-settings-hint">
            自上而下匹配，未命中时默认询问。
          </p>
        )}
      </Section>

      <Section title="自定义规则">
        <div className="xl-settings-rules">
          {draft.rules.length === 0 && (
            <p className="xl-settings-rules__empty">还没有规则，所有命令都会询问。</p>
          )}
          {draft.rules.map((rule) => (
            <div
              key={rule.id}
              className={cn(
                "xl-settings-rule",
                isInvalidRule(rule) && "is-invalid",
              )}
            >
              <Select
                value={rule.match}
                options={MATCH_OPTIONS}
                onChange={(match) =>
                  patchRule(rule.id, {
                    match: match as PermissionRule["match"],
                  })
                }
                ariaLabel="匹配方式"
                size="sm"
              />
              <Input
                value={rule.pattern}
                mono
                invalid={isInvalidRule(rule)}
                placeholder={
                  rule.match === "regex" ? "^systemctl\\s+status" : "systemctl status"
                }
                aria-label="命令模式"
                onChange={(event) =>
                  patchRule(rule.id, { pattern: event.target.value })
                }
              />
              <Select
                value={rule.action}
                options={ACTION_OPTIONS}
                onChange={(action) =>
                  patchRule(rule.id, {
                    action: action as PermissionRule["action"],
                  })
                }
                ariaLabel="命中后的动作"
                size="sm"
              />
              <IconButton
                icon="trash"
                label="删除规则"
                onClick={() => removeRule(rule.id)}
              />
            </div>
          ))}
        </div>
        <Button icon="add" size="sm" onClick={addRule}>
          添加规则
        </Button>
      </Section>
    </>
  );
}
