import { afterEach, describe, expect, it, vi } from "vitest";
import { enhancePrompt } from "./agent";
import { setApiBaseUrl, setRuntimeBaseUrl } from "./client";

afterEach(() => {
  vi.unstubAllGlobals();
  setRuntimeBaseUrl(null);
  setApiBaseUrl("http://localhost:8091");
});

describe("enhancePrompt 接口对接", () => {
  it("以 JSON 请求体提交提示词与上下文并返回优化结果", async () => {
    setApiBaseUrl("http://127.0.0.1:8091");
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("http://127.0.0.1:8091/api/v1/enhance_prompt");
      expect(init?.method).toBe("POST");
      expect(JSON.parse(String(init?.body))).toEqual({
        prompt: "nginx 502 了帮我看看",
        sessionId: "session-001",
        agentId: "100000",
        terminalSessionId: "terminal-001",
      });
      return new Response(
        JSON.stringify({ code: "0000", info: "提示词已增强", data: "请排查 nginx 502 的 upstream 配置" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const optimized = await enhancePrompt({
      prompt: "nginx 502 了帮我看看",
      sessionId: "session-001",
      agentId: "100000",
      terminalSessionId: "terminal-001",
    });

    expect(optimized).toBe("请排查 nginx 502 的 upstream 配置");
  });

  it("后端返回业务失败时抛出可展示错误", async () => {
    setApiBaseUrl("http://127.0.0.1:8091");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({ code: "E0004", info: "尚未配置模型，请先到设置中配置模型", data: null }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        ),
      ),
    );

    await expect(enhancePrompt({ prompt: "测试" })).rejects.toThrow("尚未配置模型");
  });
});
