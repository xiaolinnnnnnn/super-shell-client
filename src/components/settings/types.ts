import type { PermissionMode, PermissionRule } from "../../types/approval";
import type { ThemeName } from "../../stores/uiStore";

export type SettingsSection =
  | "general"
  | "appearance"
  | "terminal"
  | "ai"
  | "permissions"
  | "about";

export interface SettingsDraft {
  theme: ThemeName;
  terminalFontSize: number;
  terminalFontFamily: string;
  autoReconnect: boolean;
  modelId: string;
  agentId: string;
  permissionMode: PermissionMode;
  rules: PermissionRule[];
}

export interface SectionProps {
  draft: SettingsDraft;
  update: (patch: Partial<SettingsDraft>) => void;
}
