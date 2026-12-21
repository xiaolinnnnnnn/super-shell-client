import { useUiStore } from "../../../stores/uiStore";
import { userFacingMessage } from "../../../utils/userMessage";
import { HttpError, isSuccess, rawRequest, setApiBaseUrl } from "./client";

export interface AuthUser {
  userId: string;
  username: string;
  nickname: string;
  role?: string;
  cloudUid?: string | null;
  cloudBound?: boolean;
}

export interface LoginResult {
  token: string;
  user: AuthUser;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface RegisterInput {
  username: string;
  password: string;
  nickname: string;
}

export interface BindInput {
  username: string;
  localPassword: string;
  websitePassword: string;
}

export interface ChangePasswordInput {
  oldPassword: string;
  newPassword: string;
}

/** 认证接口直接读写主 API 地址；未登录时 api 门面尚未初始化，这里主动同步一次 */
function syncBaseUrl(): void {
  setApiBaseUrl(useUiStore.getState().settings.apiBaseUrl);
}

async function authRequest<T>(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  fallback: string,
): Promise<T> {
  syncBaseUrl();
  const response = await rawRequest<T>(method, path, body);
  if (!isSuccess(response.code)) {
    throw new HttpError(response.code, userFacingMessage(response.info, fallback));
  }
  return response.data as T;
}

export async function login(input: LoginInput): Promise<LoginResult> {
  return authRequest<LoginResult>("POST", "/api/v1/auth/login", input, "登录失败，请稍后重试");
}

export async function register(input: RegisterInput): Promise<LoginResult> {
  return authRequest<LoginResult>("POST", "/api/v1/auth/register", input, "注册失败，请稍后重试");
}

export async function bindAccount(input: BindInput): Promise<LoginResult> {
  return authRequest<LoginResult>("POST", "/api/v1/auth/bind", input, "绑定失败，请稍后重试");
}

export async function me(): Promise<AuthUser> {
  return authRequest<AuthUser>("GET", "/api/v1/auth/me", undefined, "获取账号信息失败");
}

export async function changePassword(input: ChangePasswordInput): Promise<void> {
  await authRequest<void>("POST", "/api/v1/auth/change_password", input, "修改密码失败，请稍后重试");
}

export async function logout(): Promise<void> {
  syncBaseUrl();
  await rawRequest<void>("POST", "/api/v1/auth/logout");
}
