/** 服务器连接配置与运行时状态 */

export type AuthType = "password" | "privateKey";

export type ConnectionStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "disconnected"
  | "error";

export type ServerGroup = "生产" | "预发" | "开发" | "未分组";

export interface ServerProfile {
  id: string;
  name: string;
  host: string;
  port: number;
  username: string;
  authType: AuthType;
  /** 一期仅演示：真实凭据由 Java 服务加密保存，不下发前端 */
  password?: string;
  privateKeyPath?: string;
  passphrase?: string;
  group: ServerGroup;
  color: string;
  note?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ServerRuntime {
  serverId: string;
  status: ConnectionStatus;
  latencyMs?: number;
  errorMessage?: string;
  connectedAt?: string;
}

/** 表单草稿：id 为空表示新建 */
export interface ServerDraft {
  id: string | null;
  name: string;
  host: string;
  port: string;
  username: string;
  authType: AuthType;
  password: string;
  privateKeyPath: string;
  passphrase: string;
  group: ServerGroup;
  color: string;
  note: string;
}

export type ServerDraftErrors = Partial<Record<keyof ServerDraft, string>>;

export const SERVER_GROUPS: ServerGroup[] = ["生产", "预发", "开发", "未分组"];

export const SERVER_COLORS = [
  "#f85149",
  "#cca700",
  "#2ea043",
  "#0078d4",
  "#bc3fbc",
  "#11a8cd",
] as const;
