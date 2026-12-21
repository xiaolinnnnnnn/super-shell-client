import { create } from "zustand";
import { persist } from "zustand/middleware";
import { dualPersistStorage, flushDualCache } from "../utils/dualCache";
import * as authApi from "../services/api/http/auth";
import type { AuthUser, BindInput, ChangePasswordInput, LoginInput, RegisterInput } from "../services/api/http/auth";
import { HttpError, setAuthToken, setAuthUserId } from "../services/api/http/client";
import { disposeAllTerminals } from "../services/terminal/registry";
import { useSessionRestoreStore } from "./sessionRestoreStore";

export type AuthStatus = "checking" | "authed" | "guest";

interface AuthState {
  token: string | null;
  user: AuthUser | null;
  status: AuthStatus;
  restore: () => Promise<void>;
  /** 重新拉取当前用户资料（后端恢复后热更新昵称 / 绑定状态；登录态失效则回登录页） */
  refreshProfile: () => Promise<boolean>;
  login: (input: LoginInput) => Promise<void>;
  register: (input: RegisterInput) => Promise<void>;
  bindAccount: (input: BindInput) => Promise<void>;
  changePassword: (input: ChangePasswordInput) => Promise<void>;
  logout: () => Promise<void>;
  clear: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set, get) => {
      const applySession = (result: { token: string; user: AuthUser }) => {
        setAuthToken(result.token);
        setAuthUserId(result.user.userId);
        set({ token: result.token, user: result.user, status: "authed" });
      };

      return {
        token: null,
        user: null,
        status: "checking",

        restore: async () => {
          const restoreStore = useSessionRestoreStore.getState();
          restoreStore.begin();
          const token = get().token;
          if (!token) {
            restoreStore.finish("未检测到本地登录，正在进入登录页…");
            setAuthToken(null);
            setAuthUserId(null);
            set({ status: "guest" });
            return;
          }

          setAuthToken(token);
          setAuthUserId(get().user?.userId ?? null);
          restoreStore.update(10, "正在验证登录状态…");

          /* 请求期间按真实等待时间推进进度并切换提示文字，避免进度条停在原地像卡死 */
          const startedAt = Date.now();
          let tick: ReturnType<typeof setInterval> | undefined;
          tick = globalThis.setInterval(() => {
            const current = useSessionRestoreStore.getState();
            if (!current.active) return;
            const elapsed = Date.now() - startedAt;
            const cap = elapsed >= 12_000 ? 96 : elapsed >= 6_000 ? 92 : 86;
            const step = elapsed < 1_200 ? 4 : elapsed < 4_000 ? 2.2 : 0.9;
            const next = Math.min(cap, current.progress + step);
            let message = "正在验证登录状态…";
            if (elapsed >= 12_000) message = "本地服务响应较慢，仍在等待验证结果…";
            else if (elapsed >= 6_000) message = "正在等待本地服务返回登录状态…";
            else if (elapsed >= 2_500) message = "正在校验登录凭据…";
            if (next !== current.progress || message !== current.message) {
              useSessionRestoreStore.getState().update(next, message);
            }
          }, 250);

          try {
            const user = await authApi.me();
            setAuthUserId(user.userId);
            useSessionRestoreStore.getState().update(97, "正在加载用户资料…");
            useSessionRestoreStore.getState().finish("正在进入工作台…");
            set({ user, status: "authed" });
          } catch (error) {
            const expired = error instanceof HttpError && (error.code === "E0401" || error.code === "401");
            if (expired) {
              useSessionRestoreStore.getState().update(97, "登录状态已失效，正在返回登录页…");
              useSessionRestoreStore.getState().finish("正在返回登录页…");
              setAuthToken(null);
              setAuthUserId(null);
              set({ token: null, user: null, status: "guest" });
              return;
            }
            /* 本地后端暂时不可达：保留本地会话进入主界面，由各业务请求自行提示 */
            useSessionRestoreStore
              .getState()
              .update(97, "本地服务暂不可用，正在使用本地登录状态…");
            useSessionRestoreStore.getState().finish("正在进入工作台…");
            set({ status: "authed" });
          } finally {
            if (tick !== undefined) globalThis.clearInterval(tick);
          }
        },

        refreshProfile: async () => {
          const { token, user } = get();
          if (!token) return false;
          setAuthToken(token);
          setAuthUserId(user?.userId ?? null);
          try {
            const next = await authApi.me();
            setAuthUserId(next.userId);
            const current = get().user;
            const same =
              current &&
              current.userId === next.userId &&
              current.username === next.username &&
              current.nickname === next.nickname &&
              current.role === next.role &&
              current.cloudUid === next.cloudUid &&
              current.cloudBound === next.cloudBound;
            if (!same) set({ user: next, status: "authed" });
            return true;
          } catch (error) {
            const expired = error instanceof HttpError && (error.code === "E0401" || error.code === "401");
            if (expired) {
              setAuthToken(null);
              setAuthUserId(null);
              set({ token: null, user: null, status: "guest" });
            }
            return false;
          }
        },

        login: async (input) => {
          applySession(await authApi.login(input));
        },

        register: async (input) => {
          applySession(await authApi.register(input));
        },

        bindAccount: async (input) => {
          applySession(await authApi.bindAccount(input));
        },

        changePassword: async (input) => {
          await authApi.changePassword(input);
          /* 后端改密后会注销该账号全部登录态，这里同步清理本地会话 */
          setAuthToken(null);
          setAuthUserId(null);
          disposeAllTerminals();
          set({ token: null, user: null, status: "guest" });
        },

        logout: async () => {
          try {
            await authApi.logout();
          } catch {
            /* 后端不可达也要清理本地登录态 */
          }
          setAuthToken(null);
          setAuthUserId(null);
          disposeAllTerminals();
          set({ token: null, user: null, status: "guest" });
          /* 重新加载页面，彻底清理上一个账号的内存态（终端 / 会话 / 服务器列表） */
          /* 等双级缓存把清理后的登录态写完 data 目录再刷新页面 */
          void flushDualCache().finally(() => {
            window.setTimeout(() => window.location.reload(), 0);
          });
        },

        clear: () => {
          setAuthToken(null);
          setAuthUserId(null);
          disposeAllTerminals();
          set({ token: null, user: null, status: "guest" });
        },
      };
    },
    {
      name: "xl.auth.v1",
      storage: dualPersistStorage as never,
      partialize: (state) => ({ token: state.token, user: state.user }),
      onRehydrateStorage: () => (state) => {
        setAuthToken(state?.token ?? null);
        setAuthUserId(state?.user?.userId ?? null);
      },
    },
  ),
);

/** 当前登录用户 ID（业务接口的历史入参；后端实际以 Sa-Token 登录用户为准） */
export function currentUserId(): string {
  return useAuthStore.getState().user?.userId ?? "default";
}
