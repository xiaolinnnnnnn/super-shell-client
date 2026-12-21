/**
 * 服务健康探针与用户数据版本接口（热更新）
 *
 * - GET /api/health            → 无需登录，判断后端是否可达
 * - GET /api/v1/sync/version   → 当前用户各数据域的内容指纹（user / ssh / models / agents / sessions / messages）
 *
 * 探测接口使用较短超时，避免后端未启动时把重连节奏拖到 15 秒。
 */
import { isSuccess, rawRequest } from "./client";

export interface SyncVersion {
  revision: string;
  sections: Record<string, string>;
}

export type SyncVersionResult =
  | { status: "ok"; version: SyncVersion }
  | { status: "offline" }
  | { status: "unauthorized" }
  | { status: "unsupported" };

const NETWORK_CODES = new Set(["NETWORK_ERROR", "TIMEOUT"]);
const AUTH_CODES = new Set(["E0401", "401"]);

/** 服务可达性：只要收到了 HTTP 响应（包括旧服务端没有该接口的 404）就算可达 */
export async function probeHealth(): Promise<boolean> {
  const response = await rawRequest<{ status?: string }>(
    "GET",
    "/api/health",
    undefined,
    undefined,
    undefined,
    3_000,
  );
  if (isSuccess(response.code)) return true;
  return !NETWORK_CODES.has(response.code);
}

/** 拉取当前用户的数据版本指纹 */
export async function fetchSyncVersion(): Promise<SyncVersionResult> {
  const response = await rawRequest<SyncVersion>(
    "GET",
    "/api/v1/sync/version",
    undefined,
    undefined,
    undefined,
    5_000,
  );
  if (isSuccess(response.code)) {
    const data = response.data;
    if (data && data.sections && typeof data.sections === "object") {
      return { status: "ok", version: data };
    }
    return { status: "unsupported" };
  }
  if (NETWORK_CODES.has(response.code)) return { status: "offline" };
  if (AUTH_CODES.has(response.code)) return { status: "unauthorized" };
  /*
   * 其余业务 / HTTP 错误（旧服务端没有该接口或统一兜底成 0001、代理 404/502 等）：
   * 先按「不支持分域指纹」降级为周期全量刷新，由实际业务请求判断服务是否真正可用。
   */
  return { status: "unsupported" };
}
