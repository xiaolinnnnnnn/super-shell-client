import type { SuperShellApi } from "../../types/api";
import type { ApiMode } from "../../types/settings";
import { useUiStore } from "../../stores/uiStore";
import { setApiBaseUrl } from "./http/client";
import { httpApi } from "./httpApi";
import { mockApi } from "./mock/mock";

/**
 * API 门面。
 *
 * 页面与 store 只依赖 `api`，实现按设置实时切换：
 * - `mock`：内置演示终端 / 演示数据，开箱即用；
 * - `http`：直连 Java(Spring) 服务（契约见 services/api/http/*）。
 *
 * 用 Proxy 而不是在每个调用点判断模式：新增 API 方法时无需同步修改门面，
 * 也不会漏掉某个方法。订阅类方法（onTerminalData 等）在调用瞬间绑定到当时
 * 的实现，之后切换模式不会影响已建立的会话。
 */
let activeImpl: SuperShellApi = mockApi;
let activeMode: ApiMode | null = null;
let activeBaseUrl: string | null = null;

function resolveImpl(): SuperShellApi {
  const { apiMode, apiBaseUrl } = useUiStore.getState().settings;
  if (apiMode !== activeMode || apiBaseUrl !== activeBaseUrl) {
    activeMode = apiMode;
    activeBaseUrl = apiBaseUrl;
    setApiBaseUrl(apiBaseUrl);
    activeImpl = apiMode === "http" ? httpApi : mockApi;
  }
  return activeImpl;
}

export const api: SuperShellApi = new Proxy({} as SuperShellApi, {
  get(_target, property, receiver) {
    const impl = resolveImpl();
    const value = Reflect.get(impl as object, property, receiver);
    return typeof value === "function" ? value.bind(impl) : value;
  },
});

/**
 * 取一份实现快照。
 * 终端实例在创建时快照 transport：切换服务端模式不会让已建立的会话
 * 把输入发到另一套实现上（新会话仍按最新设置创建）。
 */
export function getApiSnapshot(): SuperShellApi {
  return resolveImpl();
}

/** 当前实际使用的实现（状态栏 / 设置页展示用） */
export function getActiveApiMode(): ApiMode {
  resolveImpl();
  return activeMode ?? "mock";
}
