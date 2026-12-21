import type { PermissionMode, PermissionRule } from "../../types/approval";
import type { AppSettings } from "../../types/settings";
import type { ThemeName } from "../../stores/uiStore";

export type SettingsSection =
  | "general"
  | "appearance"
  | "terminal"
  | "ai"
  | "permissions"
  | "changelog"
  | "about";

/**
 * 设置草稿：应用设置整体作为一个快照，避免每加一个终端选项就改一遍
 * 类型 / readDraft / apply 三处。模型、智能体、权限等跨 store 的字段单独列。
 */
export interface SettingsDraft {
  theme: ThemeName;
  settings: AppSettings;
  modelId: string;
  agentId: string;
  permissionMode: PermissionMode;
  rules: PermissionRule[];
}

export interface SectionProps {
  draft: SettingsDraft;
  update: (patch: Partial<SettingsDraft>) => void;
  /** 只改 AppSettings 里的字段（大多数设置分区用这个） */
  updateSettings: (patch: Partial<AppSettings>) => void;
}
