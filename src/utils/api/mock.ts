import type {
  ConnectionProbe,
  SendMessageInput,
  StreamDelta,
  Unsubscribe,
  XlsshApi,
} from "../../types/api";
import type { ApprovalRequest } from "../../types/approval";
import type { ChatMessage, ChatSession } from "../../types/chat";
import type { ServerProfile } from "../../types/server";
import { aiHub } from "./aiHub";
import { FAILING_SERVER_ID, SEED_SERVERS } from "./fixtures";
import { terminalHub } from "./terminalHub";

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** 一期“服务端”存储：内存 Map，刷新即还原（真实持久化由 Java 服务承担） */
let servers: ServerProfile[] = clone(SEED_SERVERS);

export const mockApi: XlsshApi = {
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

  /* ---------------- 终端 ---------------- */

  async openTerminal(serverId: string): Promise<{ tabId: string }> {
    await delay(620);
    const server = servers.find((item) => item.id === serverId);
    if (!server) throw new Error("服务器配置不存在");
    if (server.id === FAILING_SERVER_ID) {
      throw new Error("连接失败：认证被拒绝（密码错误）");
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

  /* ---------------- AI ---------------- */

  listModels() {
    return aiHub.listModels();
  },

  listAgents() {
    return aiHub.listAgents();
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

  optimizePrompt(text: string) {
    return aiHub.optimizePrompt(text);
  },

  rollbackSession(sessionId: string, messageId: string) {
    return aiHub.rollbackSession(sessionId, messageId);
  },

  /* ---------------- 审批 ---------------- */

  decideApproval(id: string, decision: "approved" | "rejected") {
    return aiHub.decideApproval(id, decision);
  },

  onApprovalRequested(cb: (request: ApprovalRequest) => void): Unsubscribe {
    return aiHub.onApprovalRequested(cb);
  },
};
