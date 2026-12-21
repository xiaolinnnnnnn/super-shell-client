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
  /** 本期仅演示：真实凭据由 Java 服务加密保存，不下发前端 */
  password?: string;
  /** 私钥文件路径（后端回传，仅用于表单回显） */
  privateKeyPath?: string;
  /** 私钥文本：只有「上传文件 / 粘贴内容」时才有，不落 localStorage，仅内存传递 */
  privateKeyContent?: string;
  /** 私钥口令 */
  passphrase?: string;
  /** 后端是否已保存私钥（密钥认证时提示「已配置，可留空」） */
  hasPrivateKey?: boolean;
  /** 后端是否已保存密码 */
  hasPassword?: boolean;
  group: ServerGroup;
  color: string;
  note?: string;

  /* ---------- 高级连接参数（对应后端 SshConnectionRequestDTO 高级配置段） ---------- */
  /** 连接超时（秒） */
  connectTimeout: number;
  /** 保活间隔（秒），0 表示关闭 */
  keepaliveInterval: number;
  /** 登录后自动执行的命令 */
  startupCommand: string;
  /** 是否启用压缩 */
  compression: boolean;
  /** 是否严格校验主机密钥 */
  strictHostKeyCheck: boolean;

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
  /** 通过上传按钮读到的私钥内容（浏览器拿不到绝对路径，只能拿内容） */
  privateKeyContent: string;
  /** 上传时的文件名，仅用于界面提示 */
  privateKeyFileName: string;
  passphrase: string;
  /** 服务端已保存密码 / 私钥（仅用于占位提示，不参与提交） */
  hasStoredPassword?: boolean;
  hasStoredKey?: boolean;
  group: ServerGroup;
  color: string;
  note: string;

  connectTimeout: string;
  keepaliveInterval: string;
  startupCommand: string;
  compression: boolean;
  strictHostKeyCheck: boolean;
}

export type ServerDraftErrors = Partial<Record<keyof ServerDraft, string>>;

export const SERVER_GROUPS: ServerGroup[] = ["生产", "预发", "开发", "未分组"];

/**
 * 服务器左侧 2px 色条的可选色。
 *
 * <p>只保留三种语义色（生产 / 预发 / 开发）+ 三档中性灰：整套 UI 收在黑灰白里，
 * 蓝色在这里出现一次，整个侧栏就会"漏色"。灰阶用于"没特意标色"的机器。
 */
export const SERVER_COLORS = [
  "#f85149",
  "#cca700",
  "#2ea043",
  "#d4d4d4",
  "#9d9d9d",
  "#616161",
] as const;
