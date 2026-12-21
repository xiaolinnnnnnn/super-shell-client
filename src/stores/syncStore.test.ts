import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const json = (data: unknown, code = "0000") =>
  new Response(JSON.stringify({ code, info: "成功", data }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });

/**
 * 端到端（store 级）热更新测试：
 * 先启动前端（后端不可达）→ 后端恢复 → 自动全量读取数据库数据 → 数据变化后按域热刷新。
 */
describe("backend sync recovery", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", {
      hidden: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("前端先启动后后端恢复时补齐模型/智能体/会话/SSH 配置，并随数据变化热更新", async () => {
    let up = false;
    let modelLabel = "DeepSeek";
    let sections = {
      user: "1",
      ssh: "1",
      models: "1",
      agents: "1",
      sessions: "1",
      messages: "1",
    };
    const fetchMock = vi.fn(async (input: string) => {
      if (!up) throw new Error("Failed to fetch");
      const { pathname } = new URL(input);
      switch (pathname) {
        case "/api/health":
          return json({ status: "UP" });
        case "/api/v1/sync/version":
          return json({ revision: Object.values(sections).join("-"), sections });
        case "/api/v1/auth/me":
          return json({ userId: "u1", username: "xiaolin", nickname: "小林" });
        case "/api/v1/ssh/connection_list":
          return json([
            {
              connectionId: "11111111-1111-1111-1111-111111111111",
              connectionName: "生产服务器",
              host: "10.0.0.1",
              port: 22,
              username: "root",
              authType: 1,
              status: 0,
              encrypted: 1,
              userId: "u1",
              createdAt: "2026-12-20T00:00:00Z",
              updatedAt: "2026-12-20T00:00:00Z",
            },
          ]);
        case "/api/v1/model/list":
          return json([
            {
              id: 33,
              name: modelLabel,
              baseUrl: "https://api.deepseek.com/",
              modelName: "deepseek-chat",
              hasApiKey: true,
            },
          ]);
        case "/api/v1/query_ai_agent_config_list":
          return json([
            {
              agentId: "100000",
              agentName: "SSH AI Agent",
              agentDesc: "desc",
              modelConfigId: 33,
              modelReady: true,
            },
          ]);
        case "/api/v1/agent/config":
          return json({ agentId: "100000", name: "SSH AI Agent", modelConfigId: 33, modelReady: true });
        case "/api/v1/session_list":
          return json([
            {
              id: "sess-1",
              agentId: "100000",
              title: "历史会话",
              createdAt: "2026-12-20T00:00:00Z",
              updatedAt: "2026-12-20T00:00:00Z",
              messageCount: 2,
            },
          ]);
        case "/api/v1/session_messages":
          return json([
            { id: 1, sessionId: "sess-1", role: "user", content: "你好", createdAt: "2026-12-20T00:00:01Z" },
            { id: 2, sessionId: "sess-1", role: "assistant", content: "在的", createdAt: "2026-12-20T00:00:02Z" },
          ]);
        default:
          throw new Error(`unexpected request ${pathname}`);
      }
    });
    vi.stubGlobal("fetch", fetchMock);

    const { useUiStore } = await import("./uiStore");
    const { useAuthStore } = await import("./authStore");
    const { useChatStore } = await import("./chatStore");
    const { useServerStore } = await import("./serverStore");
    const { startBackendSync, useSyncStore } = await import("./syncStore");
    const { setAuthToken, setAuthUserId } = await import("../services/api/http/client");

    useUiStore.setState({
      settings: { ...useUiStore.getState().settings, apiMode: "http", apiBaseUrl: "http://localhost:8091" },
    });
    setAuthToken("token-1");
    setAuthUserId("u1");
    useAuthStore.setState({
      token: "token-1",
      user: { userId: "u1", username: "xiaolin", nickname: "小林" },
      status: "authed",
    });

    const stop = startBackendSync();
    await vi.advanceTimersByTimeAsync(0);
    expect(useSyncStore.getState().phase).toBe("offline");
    expect(useChatStore.getState().models).toHaveLength(0);

    /* 后端后启动：下一次重试探测成功后立即补齐所有数据域 */
    up = true;
    await vi.advanceTimersByTimeAsync(800);
    await vi.advanceTimersByTimeAsync(10);

    expect(useSyncStore.getState().phase).toBe("online");
    const chat = useChatStore.getState();
    expect(chat.models.map((model) => model.id)).toEqual(["33"]);
    expect(chat.agents.map((agent) => agent.id)).toEqual(["100000"]);
    expect(chat.modelId).toBe("33");
    expect(chat.sessions.map((session) => session.id)).toEqual(["sess-1"]);
    expect(chat.activeSessionId).toBe("sess-1");
    expect(chat.messages["sess-1"]?.map((message) => message.content)).toEqual(["你好", "在的"]);
    expect(useServerStore.getState().servers.map((server) => server.name)).toEqual(["生产服务器"]);

    /* 数据库变化：分域指纹变化后只刷新对应数据域 */
    modelLabel = "DeepSeek V4";
    sections = { ...sections, models: "2" };
    await vi.advanceTimersByTimeAsync(2500);
    await vi.advanceTimersByTimeAsync(10);
    expect(useChatStore.getState().models[0]?.label).toBe("DeepSeek V4");
    expect(useChatStore.getState().sessions.map((session) => session.id)).toEqual(["sess-1"]);

    stop();
  });
});
