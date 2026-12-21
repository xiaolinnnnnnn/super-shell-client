import { afterEach, describe, expect, it, vi } from "vitest";
import {
  HttpError,
  isSuccess,
  rawRequest,
  request,
  setApiBaseUrl,
  setRuntimeBaseUrl,
} from "./client";

afterEach(() => {
  vi.unstubAllGlobals();
  setRuntimeBaseUrl(null);
  setApiBaseUrl("http://localhost:8091");
});

const jsonResponse = (body: unknown, init: ResponseInit = {}) =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });

describe("http client", () => {
  it("成功码包含 0000 / 0 / 200", () => {
    expect(isSuccess("0000")).toBe(true);
    expect(isSuccess("0")).toBe(true);
    expect(isSuccess(200)).toBe(true);
    expect(isSuccess("500")).toBe(false);
    expect(isSuccess(undefined)).toBe(false);
  });

  it("拼接 baseUrl 与查询参数，并返回 data", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      expect(url).toBe("http://10.0.0.2:8091/api/v1/ssh/connection_list?userId=default");
      return jsonResponse({ code: "0000", info: "ok", data: [{ id: 1 }] });
    });
    vi.stubGlobal("fetch", fetchMock);
    setApiBaseUrl("http://10.0.0.2:8091/");

    const data = await request<{ id: number }[]>("GET", "/api/v1/ssh/connection_list", undefined, {
      userId: "default",
      empty: undefined,
    });
    expect(data).toEqual([{ id: 1 }]);
  });

  it("业务错误码抛 HttpError 并保留 code", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({ code: "ILLEGAL_PARAMETER", info: "会话不存在", data: null }),
      ),
    );
    await expect(request("GET", "/api/v1/ssh/terminal/read")).rejects.toMatchObject({
      code: "ILLEGAL_PARAMETER",
      message: "会话不存在",
    });
    await expect(request("GET", "/api/v1/ssh/terminal/read")).rejects.toBeInstanceOf(
      HttpError,
    );
  });

  it("HTTP 非 2xx 转为状态码错误并给中文说明", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("nope", { status: 502, statusText: "Bad Gateway" })),
    );
    const result = await rawRequest("GET", "/health");
    expect(result.code).toBe("502");
    expect(result.info).toBe("服务暂时不可用，请稍后重试");
  });

  it("疑似技术细节的业务错误文案会被兜底替换", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        jsonResponse({
          code: "0001",
          info: "连接失败: SSH会话不可用 connectionId=abc123",
          data: null,
        }),
      ),
    );
    await expect(request("POST", "/api/v1/ssh/connect")).rejects.toMatchObject({
      message: "操作失败，请稍后重试",
    });
  });

  it("网络异常被归类为 NETWORK_ERROR", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new Error("connect ECONNREFUSED");
      }),
    );
    const result = await rawRequest("GET", "/api/v1/ssh/connection_list");
    expect(result.code).toBe("NETWORK_ERROR");
    expect(result.data).toBeNull();
  });

  it("空响应体按成功处理", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("", { status: 200 })));
    await expect(request("POST", "/api/v1/ssh/connect")).resolves.toBeNull();
  });

  it("桌面端运行时地址覆盖设置地址，清空后恢复", async () => {
    const urls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        urls.push(url);
        return jsonResponse({ code: "0000", info: "ok", data: null });
      }),
    );
    setApiBaseUrl("https://term.xiaolin.help");
    setRuntimeBaseUrl("http://127.0.0.1:54321/");
    await request("GET", "/api/health");
    expect(urls[0]).toBe("http://127.0.0.1:54321/api/health");

    setRuntimeBaseUrl(null);
    await request("GET", "/api/health");
    expect(urls[1]).toBe("https://term.xiaolin.help/api/health");
  });
});
