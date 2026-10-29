import type { XlsshApi } from "../../types/api";
import { mockApi } from "./mock";

/**
 * 页面与 store 只依赖这个门面。
 * 接入 Java(Spring) 服务时，把这里换成 httpApi 实现即可，调用方零改动。
 */
export const api: XlsshApi = mockApi;

/** 一期界面常驻 Mock 标记，避免把演示数据误认为真实连接 */
export const IS_MOCK = true;
