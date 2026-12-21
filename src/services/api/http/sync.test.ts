import { afterEach, describe, expect, it, vi } from "vitest";
import { setApiBaseUrl } from "./client";
import { fetchSyncVersion, probeHealth } from "./sync";

afterEach(() => {
  vi.unstubAllGlobals();
  setApiBaseUrl("http://localhost:8091");
});

const jsonResponse = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });

describe("后端健康探针与数据版本接口", () => {
  it("health 成功返回可达", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => jsonResponse({ code: "0000", info: "ok", data: { status: "UP" } })),
    );
    setApiBaseUrl("http://localhost:8091");
    await expect(probeHealth()).resolves.toBe(true);
  });

  it("health 连接失败时判定不可达", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connect ECONNREFUSED");
      }),
    );
    await expect(probeHealth()).resolves.toBe(false);
  });

  it("旧服务端没有 health 接口（404）仍视为进程可达", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not found", { status: 404 })),
    );
    await expect(probeHealth()).resolves.toBe(true);
  });

  it("version 返回分域指纹", async () => {
    const sections = { user: "u1", ssh: "s1", models: "m1", agents: "a1", sessions: "c1", messages: "x1" };
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        expect(url).toBe("http://localhost:8091/api/v1/sync/version");
        return jsonResponse({ code: "0000", info: "ok", data: { revision: "rev", sections } });
      }),
    );
    await expect(fetchSyncVersion()).resolves.toEqual({
      status: "ok",
      version: { revision: "rev", sections },
    });
  });

  it("version 连接失败判定离线", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("Failed to fetch");
      }),
    );
    await expect(fetchSyncVersion()).resolves.toEqual({ status: "offline" });
  });

  it("version 404 / 旧服务端兜底错误判定不支持（降级全量刷新）", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("not found", { status: 404 })),
    );
    await expect(fetchSyncVersion()).resolves.toEqual({ status: "unsupported" });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ code: "0001", info: "操作失败，请稍后重试", data: null }),
      ),
    );
    await expect(fetchSyncVersion()).resolves.toEqual({ status: "unsupported" });
  });

  it("version 业务未登录码判定登录态失效", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ code: "E0401", info: "登录已失效，请重新登录", data: null }, { status: 401 }),
      ),
    );
    await expect(fetchSyncVersion()).resolves.toEqual({ status: "unauthorized" });
  });
});
