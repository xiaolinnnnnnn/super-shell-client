/**
 * SSH 连接管理 API（契约对齐 walissh-client-master `src/api/sshConnection.ts`）
 * 后端前缀：/api/v1/ssh
 */
import { getAuthUserId, http } from "./client";
import type { AuthType, ConnectionStatus, ServerProfile } from "../../../types/server";

const BASE = "/api/v1/ssh";

/** 后端 SshConnectionResponseDTO */
export interface SshConnectionDTO {
  connectionId: string;
  connectionName: string;
  host: string;
  port: number;
  username: string;
  authType: number;
  status: number;
  encrypted: number;
  /** 私钥文件路径（仅回显；私钥内容不下发） */
  privateKeyPath?: string;
  /** 是否已保存私钥 / 密码（用于「已配置，可留空」提示） */
  hasPrivateKey?: boolean;
  hasPassword?: boolean;
  userId: string;
  createdAt: string;
  updatedAt: string;
}

/** 创建 / 更新连接请求体（SshConnectionPayload） */
export interface SshConnectionPayload {
  connectionId?: string;
  connectionName: string;
  host: string;
  port: number;
  username: string;
  authType: number;
  password?: string;
  /** 私钥内容，或私钥文件绝对路径（服务端会把路径读成内容后加密落库） */
  privateKey?: string;
  /** 私钥口令（私钥未加密时留空） */
  privateKeyPassphrase?: string;
  userId?: string;
  connectTimeout?: number;
  keepaliveInterval?: number;
  startupCommand?: string;
  compression?: boolean;
  strictHostKeyCheck?: boolean;
}

/** 后端状态码 → 前端状态 */
export function toConnectionStatus(status: number): ConnectionStatus {
  switch (status) {
    case 1:
      return "connected";
    case 2:
      return "connecting";
    case 3:
      return "error";
    default:
      return "disconnected";
  }
}

export function toAuthType(authType: number): AuthType {
  return authType === 2 ? "privateKey" : "password";
}

export function toBackendAuthType(authType: AuthType): number {
  return authType === "privateKey" ? 2 : 1;
}

/**
 * DTO → 前端模型。
 * `group` / `color` / `note` 是纯前端扩展字段，后端没有对应列，
 * 由 httpApi 通过本地元数据覆盖（见 `mergeLocalMeta`）。
 */
export function toServerProfile(dto: SshConnectionDTO): ServerProfile {
  return {
    id: dto.connectionId,
    name: dto.connectionName,
    host: dto.host,
    port: dto.port,
    username: dto.username,
    authType: toAuthType(dto.authType),
    privateKeyPath: dto.privateKeyPath,
    hasPrivateKey: dto.hasPrivateKey,
    hasPassword: dto.hasPassword,
    group: "未分组",
    color: "#9d9d9d",
    /* 后端 response 不带高级配置，值由本地元数据补（见 httpApi.saveMeta） */
    connectTimeout: 15,
    keepaliveInterval: 10,
    startupCommand: "",
    compression: true,
    strictHostKeyCheck: false,
    createdAt: dto.createdAt ?? new Date().toISOString(),
    updatedAt: dto.updatedAt ?? new Date().toISOString(),
  };
}

export function toPayload(
  profile: ServerProfile,
  options: { userId?: string } = {},
): SshConnectionPayload {
  return {
    connectionId: profile.id || undefined,
    connectionName: profile.name,
    host: profile.host,
    port: profile.port,
    username: profile.username,
    authType: toBackendAuthType(profile.authType),
    password: profile.authType === "password" ? profile.password : undefined,
    /* 优先发「私钥内容」（上传/粘贴），没有内容时发路径，由服务端读文件 */
    privateKey:
      profile.authType === "privateKey"
        ? profile.privateKeyContent?.trim() || profile.privateKeyPath?.trim() || undefined
        : undefined,
    privateKeyPassphrase:
      profile.authType === "privateKey" ? profile.passphrase || undefined : undefined,
    userId: options.userId ?? getAuthUserId(),
    /* 后端单位是「秒」，不要传毫秒 */
    connectTimeout: profile.connectTimeout ?? 15,
    keepaliveInterval: profile.keepaliveInterval ?? 10,
    startupCommand: profile.startupCommand?.trim() || undefined,
    compression: profile.compression ?? true,
    strictHostKeyCheck: profile.strictHostKeyCheck ?? false,
  };
}

export const sshApi = {
  create: (payload: SshConnectionPayload) =>
    http.post<SshConnectionDTO>(`${BASE}/create_connection`, payload),
  update: (payload: SshConnectionPayload) =>
    http.post<SshConnectionDTO>(`${BASE}/update_connection`, payload),
  remove: (connectionId: string) =>
    http.post<void>(`${BASE}/delete_connection`, undefined, { connectionId }),
  get: (connectionId: string) =>
    http.get<SshConnectionDTO>(`${BASE}/get_connection`, { connectionId }),
  list: (userId = getAuthUserId()) =>
    http.get<SshConnectionDTO[]>(`${BASE}/connection_list`, { userId }),
  /** 连通性探测：不改状态、不留会话，支持未保存的表单参数 */
  test: (payload: SshConnectionPayload) =>
    http.post<{ success: boolean; latencyMs: number; message: string }>(
      `${BASE}/test`,
      payload,
    ),
  connect: (connectionId: string) =>
    http.post<void>(`${BASE}/connect`, undefined, { connectionId }),
  disconnect: (connectionId: string) =>
    http.post<void>(`${BASE}/disconnect`, undefined, { connectionId }),
};
