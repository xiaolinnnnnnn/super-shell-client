import type {
  ConnectionProbe,
  SendMessageInput,
  StreamDelta,
  Unsubscribe,
  SuperShellApi,
} from "../../../types/api";
import type { ApprovalRequest } from "../../../types/approval";
import type { AgentConfigInfo, ModelConfigInput, ModelInfo, ModelTestResult, PromptOptimizeInput } from "../../../types/ai";
import type { ChatMessage, ChatSession } from "../../../types/chat";
import type { ServerProfile } from "../../../types/server";
import { aiHub } from "./aiHub";
import { AGENTS, FAILING_SERVER_ID, SEED_SERVERS } from "./fixtures";
import { providerOf } from "../../../utils/modelConfig";
import { terminalHub } from "./terminalHub";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** 一期“服务端”存储：内存 Map，刷新即还原（真实持久化由 Java 服务承担） */
let servers: ServerProfile[] = clone(SEED_SERVERS);

/** 演示模式的模型配置：与正式服务一致，初始为空，由用户自己添加 */
let mockModels: ModelInfo[] = [];
let mockModelKeys = new Map<string, string>();
let mockAgentBindings = new Map<string, string>();
let mockModelSeq = 1;

function mockAgentBinding(agentId: string): string | null {
  const bound = mockAgentBindings.get(agentId) ?? mockModels[0]?.id ?? null;
  if (bound && !mockModels.some((model) => model.id === bound)) return null;
  return bound;
}

export const mockApi: SuperShellApi = {
  /* ---------------- 服务器 ---------------- */

  async listServers(): Promise<ServerProfile[]> {
    await delay(240);
    return clone(servers);
  },

  async saveServer(profile: ServerProfile): Promise<ServerProfile> {
    await delay(180);
    const index = servers.findIndex((item) => item.id === profile.id);
    const next = { ...profile, updatedAt: new Date().toISOString() };
    if (index >= 0) {
      servers = servers.map((item) => (item.id === profile.id ? next : item));
    } else {
      servers = [...servers, next];
    }
    return clone(next);
  },

  async deleteServer(id: string): Promise<void> {
    await delay(160);
    servers = servers.filter((item) => item.id !== id);
  },

  async testConnection(profile: ServerProfile): Promise<ConnectionProbe> {
    await delay(820);
    if (profile.host.trim() === "" || profile.username.trim() === "") {
      return { ok: false, latencyMs: 0, message: "主机或用户名为空" };
    }
    if (profile.id === FAILING_SERVER_ID) {
      return { ok: false, latencyMs: 0, message: "认证被拒绝：密码错误" };
    }
    return { ok: true, latencyMs: 18 + Math.round(Math.random() * 42) };
  },

  /* ---------------- 连接生命周期 ---------------- */

  async connectServer(serverId: string): Promise<void> {
    await delay(120);
    if (serverId === FAILING_SERVER_ID) {
      throw new Error("连接失败：用户名或密码不正确");
    }
  },

  async disconnectServer(): Promise<void> {
    await delay(60);
  },

  /* ---------------- 终端 ---------------- */

  async openTerminal(serverId: string): Promise<{ tabId: string }> {
    await delay(620);
    const server = servers.find((item) => item.id === serverId);
    if (!server) throw new Error("该服务器已被删除，请刷新列表后重试");
    if (server.id === FAILING_SERVER_ID) {
      throw new Error("连接失败：用户名或密码不正确");
    }
    const tabId = terminalHub.open({
      user: server.username,
      host: server.host,
      serverName: server.name,
    });
    return { tabId };
  },

  async writeTerminal(tabId: string, data: string): Promise<void> {
    terminalHub.write(tabId, data);
  },

  async resizeTerminal(): Promise<void> {
    // MockShell 不依赖终端尺寸；接入 Java 后转为 WebSocket resize 帧
  },

  async closeTerminal(tabId: string): Promise<void> {
    terminalHub.close(tabId);
  },

  onTerminalData(tabId: string, cb: (chunk: string) => void): Unsubscribe {
    return terminalHub.onData(tabId, cb);
  },

  onTerminalBusy(tabId: string, cb: (busy: boolean) => void): Unsubscribe {
    return terminalHub.onBusy(tabId, cb);
  },

  onTerminalClosed(_tabId: string, _cb: (reason: string) => void): Unsubscribe {
    /* 演示模式不会真的断连，保持契约完整即可 */
    return () => undefined;
  },

  /* ---------------- AI ---------------- */

  async listModels(): Promise<ModelInfo[]> {
    await delay(120);
    return clone(mockModels);
  },

  async saveModel(input: ModelConfigInput): Promise<ModelInfo> {
    await delay(180);
    const id = input.id ?? String(mockModelSeq++);
    const previous = mockModels.find((model) => model.id === id);
    const apiKey = input.apiKey?.trim() || mockModelKeys.get(id) || "";
    mockModelKeys.set(id, apiKey);
    const next: ModelInfo = {
      id,
      label: input.name.trim(),
      modelName: input.modelName.trim(),
      baseUrl: input.baseUrl.trim().replace(/\/+$/, "") + "/",
      completionsPath: input.completionsPath?.trim() || previous?.completionsPath || "v1/chat/completions",
      reasoningEffort: input.reasoningEffort?.trim() || undefined,
      hasApiKey: Boolean(apiKey),
      apiKeyMasked:
        apiKey.length <= 8 ? "****" : `${apiKey.slice(0, 4)}****${apiKey.slice(-4)}`,
      provider: providerOf(input.baseUrl),
      createdAt: previous?.createdAt ?? new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    mockModels = previous
      ? mockModels.map((model) => (model.id === id ? next : model))
      : [...mockModels, next];
    return clone(next);
  },

  async deleteModel(id: string): Promise<void> {
    await delay(140);
    mockModels = mockModels.filter((model) => model.id !== id);
    mockModelKeys.delete(id);
    for (const [agentId, modelId] of mockAgentBindings.entries()) {
      if (modelId === id) mockAgentBindings.delete(agentId);
    }
  },

  async revealModelKey(id: string): Promise<string> {
    await delay(80);
    return mockModelKeys.get(id) ?? "";
  },

  async testModel(input: ModelConfigInput): Promise<ModelTestResult> {
    await delay(520);
    if (!input.baseUrl.trim() || !input.modelName.trim()) {
      throw new Error("模型连接测试失败，请检查接口地址、密钥与模型名称是否正确");
    }
    return { ok: true, latencyMs: 180 + Math.round(Math.random() * 180) };
  },

  async getAgentConfig(agentId?: string): Promise<AgentConfigInfo> {
    const id = agentId || AGENTS[0]?.id || "100000";
    const agent = AGENTS.find((item) => item.id === id);
    const bound = mockAgentBinding(id);
    return {
      agentId: id,
      name: agent?.label ?? "SSH AI Agent",
      description: agent?.description,
      modelConfigId: bound,
      modelReady: Boolean(bound),
    };
  },

  async bindAgentModel(agentId: string, modelConfigId: string): Promise<AgentConfigInfo> {
    await delay(120);
    if (!mockModels.some((model) => model.id === modelConfigId)) {
      throw new Error("模型配置不存在或已被删除");
    }
    mockAgentBindings.set(agentId, modelConfigId);
    return mockApi.getAgentConfig(agentId);
  },

  async listAgents() {
    const agents = await aiHub.listAgents();
    return agents.map((agent) => {
      const bound = mockAgentBinding(agent.id);
      return {
        ...agent,
        modelConfigId: bound,
        modelReady: Boolean(bound),
      };
    });
  },

  listSessions(query?: string): Promise<ChatSession[]> {
    return aiHub.listSessions(query);
  },

  listMessages(sessionId: string): Promise<ChatMessage[]> {
    return aiHub.listMessages(sessionId);
  },

  sendMessage(input: SendMessageInput): Promise<{ messageId: string }> {
    return aiHub.sendMessage(input);
  },

  onMessageDelta(
    sessionId: string,
    cb: (delta: StreamDelta) => void,
  ): Unsubscribe {
    return aiHub.onMessageDelta(sessionId, cb);
  },

  stopGeneration(sessionId: string): Promise<void> {
    return aiHub.stopGeneration(sessionId);
  },

  optimizePrompt(input: PromptOptimizeInput) {
    return aiHub.optimizePrompt(input.prompt);
  },

  /* ---------------- 审批 ---------------- */

  decideApproval(id: string, decision: "approved" | "rejected") {
    return aiHub.decideApproval(id, decision);
  },

  onApprovalRequested(cb: (request: ApprovalRequest) => void): Unsubscribe {
    return aiHub.onApprovalRequested(cb);
  },
};
