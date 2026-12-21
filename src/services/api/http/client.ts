/**
 * HTTP 客户端（对齐 walissh-client-master `src/api/request.ts` 的响应约定）
 *
 * 后端统一返回 `{ code, info, data }`，`code === '0000'` 为成功。
 * 这里额外兼容 `'0'` / `'200'`，避免不同服务的成功码不一致时前端静默失败。
 */
import { DEFAULT_API_BASE_URL } from "../../../types/settings";
import { friendlyHttpStatus, userFacingMessage } from "../../../utils/userMessage";

export interface ApiResponse<T = unknown> {
  code: string;
  info: string;
  data: T | null;
}

export class HttpError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = "HttpError";
    this.code = code;
    this.status = status;
  }
}

const SUCCESS_CODES = new Set(["0000", "0", "200"]);
const TIMEOUT_MS = 15_000;

export function isSuccess(code: string | number | undefined | null): boolean {
  return code !== undefined && code !== null && SUCCESS_CODES.has(String(code));
}

/** 运行时可变：设置页保存后立即生效，无需刷新 */
let baseUrl = DEFAULT_API_BASE_URL;
/** 桌面内嵌后端的运行时覆盖地址（动态随机端口）；存在时无视设置里的线上地址 */
let runtimeBaseUrl: string | null = null;

export function setApiBaseUrl(url: string): void {
  baseUrl = url.trim().replace(/\/+$/, "");
}

export function setRuntimeBaseUrl(url: string | null): void {
  const trimmed = url?.trim().replace(/\/+$/, "") ?? "";
  runtimeBaseUrl = trimmed || null;
}

export function getApiBaseUrl(): string {
  return runtimeBaseUrl ?? baseUrl;
}

/** 本地登录态 token（Sa-Token，Authorization: Bearer <token>） */
let authToken: string | null = null;
/** 登录态失效（401）回调：登录/注册/绑定接口自身除外 */
let unauthorizedHandler: (() => void) | null = null;

export function setAuthToken(token: string | null): void {
  authToken = token;
}

export function getAuthToken(): string | null {
  return authToken;
}

export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

/** 当前登录用户 ID（业务请求里的历史入参；后端以 Sa-Token 登录用户为准） */
let authUserId: string | null = null;

export function setAuthUserId(userId: string | null): void {
  authUserId = userId;
}

export function getAuthUserId(fallback = "default"): string {
  return authUserId || fallback;
}

export function authHeaders(): Record<string, string> {
  return authToken ? { Authorization: `Bearer ${authToken}` } : {};
}

type Params = Record<string, string | number | boolean | undefined | null>;

function buildUrl(path: string, params?: Params): string {
  let url = `${getApiBaseUrl()}${path}`;
  if (!params) return url;
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
    .join("&");
  if (query) url += `?${query}`;
  return url;
}

/** 原始请求：网络错误也会被转换成 ApiResponse，便于调用方统一判断 */
export async function rawRequest<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  params?: Params,
  signal?: AbortSignal,
  timeoutMs: number = TIMEOUT_MS,
): Promise<ApiResponse<T>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });

  try {
    const headers: Record<string, string> = { ...authHeaders() };
    if (body) headers["Content-Type"] = "application/json";
    const response = await fetch(buildUrl(path, params), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      const errorText = await response.text().catch(() => "");
      let payload: ApiResponse<T> | null = null;
      if (errorText) {
        try {
          payload = JSON.parse(errorText) as ApiResponse<T>;
        } catch {
          payload = null;
        }
      }
      if (response.status === 401 && !path.startsWith("/api/v1/auth/")) {
        unauthorizedHandler?.();
      }
      if (payload && typeof payload.code === "string" && payload.info) {
        return { code: payload.code, info: payload.info, data: null };
      }
      /* 只给用户可读的中文说明；状态码保留在 code 里供调用方判断，statusText 不入 UI */
      return {
        code: String(response.status),
        info: friendlyHttpStatus(response.status),
        data: null,
      };
    }

    const text = await response.text();
    if (!text) return { code: "0000", info: "ok", data: null as T };
    try {
      return JSON.parse(text) as ApiResponse<T>;
    } catch {
      return {
        code: "INVALID_RESPONSE",
        info: "服务返回数据异常，请稍后重试",
        data: null,
      };
    }
  } catch (error) {
    if ((error as Error)?.name === "AbortError") {
      return { code: "TIMEOUT", info: "请求超时，请稍后重试", data: null };
    }
    return {
      code: "NETWORK_ERROR",
      info: "无法连接到服务，请检查网络后重试",
      data: null,
    };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

/** 业务请求：非成功码抛 HttpError，调用方只处理成功分支 */
export async function request<T>(
  method: "GET" | "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  params?: Params,
  signal?: AbortSignal,
): Promise<T> {
  const response = await rawRequest<T>(method, path, body, params, signal);
  if (!isSuccess(response.code)) {
    throw new HttpError(
      response.code,
      userFacingMessage(response.info, "操作失败，请稍后重试"),
    );
  }
  return response.data as T;
}

export const http = {
  get: <T>(path: string, params?: Params, signal?: AbortSignal) =>
    request<T>("GET", path, undefined, params, signal),
  post: <T>(path: string, body?: unknown, params?: Params, signal?: AbortSignal) =>
    request<T>("POST", path, body, params, signal),
  put: <T>(path: string, body?: unknown, params?: Params) =>
    request<T>("PUT", path, body, params),
  del: <T>(path: string, params?: Params) => request<T>("DELETE", path, undefined, params),
};

export const get = http.get;
export const post = http.post;
