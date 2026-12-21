/**
 * Java(Spring) 服务实现。
 *
 * 与 `mockApi` 同一份 SuperShellApi 契约，页面与 store 零改动切换。
 * 后端没有的能力集中在本文件底部（AI 历史、提示词优化、审批），
 * 现阶段做前端兜底并明确标注，避免"看起来能用其实是假的"。
 */
import type {
  ConnectionProbe,
  SendMessageInput,
  StreamDelta,
  Unsubscribe,
  SuperShellApi,
} from "../../types/api";
import type { ApprovalRequest } from "../../types/approval";
import type { AgentConfigInfo, AgentInfo, ModelConfigInput, ModelInfo, ModelTestResult, PromptOptimizeInput, PromptOptimizeResult } from "../../types/ai";
import type { ChatMessage, ChatSession } from "../../types/chat";
import type { ServerGroup, ServerProfile } from "../../types/server";
import { EventBus } from "./eventBus";
import { userFacingMessage } from "../../utils/userMessage";
import {
  cancelChat,
  chatStream,
  createSession,
  enhancePrompt,
  deleteSession as deleteRemoteSession,
  queryAgents,
  queryMessages,
  querySessions,
  renameSession as renameRemoteSession,
  type MessageRow,
  type SSEEvent,
} from "./http/agent";
import {
  bindAgentModel,
  deleteModelConfig,
  getAgentConfig,
  listModelConfigs,
  revealModelApiKey,
  saveModelConfig,
  testModelConfig,
} from "./http/model";
import { httpTerminal } from "./http/terminal";
import { sshApi, toPayload, toServerProfile } from "./http/ssh";
import { getAuthUserId } from "./http/client";
import { readRaw, writeRaw } from "../../utils/dualCache";

const META_KEY = "xl.server.meta.v1";

interface ServerLocalMeta {
  group: ServerGroup;
  color: string;
  note?: string;
  /* 后端 response 不下发高级配置，写成功后在前端记一份 */
  connectTimeout?: number;
  keepaliveInterval?: number;
  startupCommand?: string;
  compression?: boolean;
  strictHostKeyCheck?: boolean;
}

/** 后端没有分组 / 颜色 / 备注列，这层元数据放本地（与 walissh 的纯连接模型兼容） */
function readLocalMeta(): Record<string, ServerLocalMeta> {
  try {
    return JSON.parse(readRaw(META_KEY) ?? "{}") as Record<
      string,
      ServerLocalMeta
    >;
  } catch {
    return {};
  }
}

function writeLocalMeta(meta: Record<string, ServerLocalMeta>): void {
  try {
    writeRaw(META_KEY, JSON.stringify(meta));
  } catch {
    // 隐私模式下 localStorage 不可用，元数据退化为会话内有效
  }
}

function mergeMeta(profile: ServerProfile): ServerProfile {
  const meta = readLocalMeta()[profile.id];
  return meta ? { ...profile, ...meta } : profile;
}

function saveMeta(profile: ServerProfile): void {
  const meta = readLocalMeta();
  meta[profile.id] = {
    group: profile.group,
    color: profile.color,
    note: profile.note,
    /* 后端 response 不下发配置段，高级参数只能本地记住 */
    connectTimeout: profile.connectTimeout,
    keepaliveInterval: profile.keepaliveInterval,
    startupCommand: profile.startupCommand,
    compression: profile.compression,
    strictHostKeyCheck: profile.strictHostKeyCheck,
  };
  writeLocalMeta(meta);
}

/** 后端真实存在的连接 id：新建连接的 id 由前端生成，不能据此走 update */
const knownConnectionIds = new Set<string>();

const deltaBus = new EventBus<StreamDelta>();
const approvalBus = new EventBus<ApprovalRequest>();
const abortControllers = new Map<string, AbortController>();

/** 本地会话 id → 后端会话 id */
const remoteSessions = new Map<string, string>();

/** 后端消息行 → 前端消息（只保留对话角色，工具行不进气泡） */
function toChatMessages(rows: MessageRow[]): ChatMessage[] {
  return rows
    .filter((row) => row.role === "user" || row.role === "assistant" || row.role === "model")
    .map((row) => ({
      id: String(row.id),
      sessionId: row.sessionId,
      role: row.role === "model" ? "assistant" : (row.role as "user" | "assistant"),
      content: row.content ?? "",
      status: "done" as const,
      createdAt: row.createdAt ?? new Date().toISOString(),
    }));
}

export const httpApi: SuperShellApi = {
  /* ---------------- 服务器 ---------------- */

  async listServers(): Promise<ServerProfile[]> {
    const list = await sshApi.list(getAuthUserId());
    const profiles = (list ?? []).map((dto) => mergeMeta(toServerProfile(dto)));
    for (const profile of profiles) knownConnectionIds.add(profile.id);
    return profiles;
  },

  async saveServer(profile: ServerProfile): Promise<ServerProfile> {
    const isRemote = knownConnectionIds.has(profile.id);
    const payload = toPayload(profile);
    const dto = isRemote
      ? await sshApi.update({ ...payload, connectionId: profile.id })
      : await sshApi.create({ ...payload, connectionId: undefined });
    knownConnectionIds.add(dto.connectionId);
    const next = mergeMeta(toServerProfile(dto));
    /* 分组 / 颜色 / 备注是前端扩展字段：按后端 id 落本地元数据 */
    saveMeta({ ...next, ...profile, id: next.id });
    /* 私钥内容、密码与口令已经交给本机服务端加密保存，列表里不再保留任何明文凭据 */
    return {
      ...next,
      ...profile,
      id: next.id,
      privateKeyContent: undefined,
      password: undefined,
      passphrase: undefined,
    };
  },

  async deleteServer(id: string): Promise<void> {
    await sshApi.remove(id);
    knownConnectionIds.delete(id);
    const meta = readLocalMeta();
    delete meta[id];
    writeLocalMeta(meta);
  },

  /**
   * 连通性探测：走后端 `/ssh/test`。
   *
   * 以前是「临时建连接 → connect → 查状态 → 删除」这套绕路，既慢又会往列表里塞脏数据；
   * 现在后端只建一个临时会话验证认证，不落库、不改状态，前端直接拿 success / latencyMs / message。
   */
  async testConnection(profile: ServerProfile): Promise<ConnectionProbe> {
    const started = performance.now();
    try {
      /*
       * 带上 connectionId：编辑已保存的连接时，密码/私钥不会回传前端，
       * 后端据此复用库里那份凭据（否则会报「缺少认证信息」）。
       * /ssh/test 只建临时会话，不会改状态，传 id 是安全的。
       */
      const probe = await sshApi.test(toPayload(profile));
      return {
        ok: probe.success,
        latencyMs: probe.latencyMs ?? Math.round(performance.now() - started),
        message: probe.success
          ? undefined
          : userFacingMessage(probe.message, "连接失败，请检查主机地址、端口和认证信息"),
      };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Math.round(performance.now() - started),
        message: userFacingMessage(error instanceof Error ? error.message : "", "连接失败，请检查主机地址、端口和认证信息"),
      };
    }
  },

  async connectServer(serverId: string): Promise<void> {
    await sshApi.connect(serverId);
  },

  async disconnectServer(serverId: string): Promise<void> {
    await sshApi.disconnect(serverId);
  },

  /* ---------------- 终端 ---------------- */

  async openTerminal(serverId, cols, rows) {
    /* 终端会话依赖已建立的 SSH 连接：先 connect（幂等），再开会话 */
    await sshApi.connect(serverId).catch(() => undefined);
    const { tabId } = await httpTerminal.open(serverId, cols, rows);
    return { tabId };
  },

  async writeTerminal(tabId, data) {
    httpTerminal.write(tabId, data);
  },

  async resizeTerminal(tabId, cols, rows) {
    httpTerminal.resize(tabId, cols, rows);
  },

  async closeTerminal(tabId) {
    await httpTerminal.close(tabId);
  },

  onTerminalData(tabId, cb) {
    return httpTerminal.onData(tabId, cb);
  },

  onTerminalBusy(tabId, cb) {
    return httpTerminal.onBusy(tabId, cb);
  },

  onTerminalClosed(tabId, cb) {
    return httpTerminal.onClosed(tabId, cb);
  },

  /* ---------------- AI ---------------- */

  async listModels(): Promise<ModelInfo[]> {
    /* 模型配置由后端按当前登录用户隔离维护，前端不再保留任何写死的假模型 */
    return listModelConfigs();
  },

  async saveModel(input: ModelConfigInput): Promise<ModelInfo> {
    return saveModelConfig(input);
  },

  async deleteModel(id: string): Promise<void> {
    await deleteModelConfig(id);
  },

  async revealModelKey(id: string): Promise<string> {
    return revealModelApiKey(id);
  },

  async testModel(input: ModelConfigInput): Promise<ModelTestResult> {
    return testModelConfig(input);
  },

  async getAgentConfig(agentId?: string): Promise<AgentConfigInfo> {
    return getAgentConfig(agentId);
  },

  async bindAgentModel(agentId: string, modelConfigId: string): Promise<AgentConfigInfo> {
    return bindAgentModel(agentId, modelConfigId);
  },

  async listAgents(): Promise<AgentInfo[]> {
    const agents = await queryAgents();
    return agents.map((agent) => ({
      id: agent.agentId,
      label: agent.agentName,
      description: agent.agentDesc,
      icon: "sparkle",
      modelConfigId:
        agent.modelConfigId === null || agent.modelConfigId === undefined
          ? null
          : String(agent.modelConfigId),
      modelReady: Boolean(agent.modelReady),
    }));
  },

  async listSessions(): Promise<ChatSession[]> {
    /*
     * 会话列表完全以数据库为准（chat_session 表，create_session 时落库、首条消息写标题）。
     * 以前查不到就用一份本地数组兜底，结果"看着有历史、刷新就变样"——
     * 现在把失败透出去，让上层提示「会话加载失败」，而不是拿假数据糊住。
     *
     * limit 取 50：历史抽屉还没有分页，后端默认只给 20 条会让老会话「消失」。
     */
    const rows = await querySessions(getAuthUserId(), undefined, 50);
    return rows.map((row) => ({
      id: row.id,
      /* 列表里的 id 就是后端 id，显式记一份，删除 / 重命名不用再猜 */
      remoteId: row.id,
      title: row.title?.trim() || "新的对话",
      createdAt: row.createdAt ?? new Date().toISOString(),
      updatedAt: row.updatedAt ?? row.createdAt ?? new Date().toISOString(),
      messageCount: row.messageCount ?? 0,
    }));
  },

  async listMessages(sessionId: string): Promise<ChatMessage[]> {
    /* 入参是后端 sessionId（store 通过 ChatSession.remoteId 解析后传入） */
    const rows = await queryMessages(sessionId);
    return toChatMessages(rows).map((message) => ({ ...message, sessionId }));
  },

  /** 加载更早的历史消息（游标 = 当前最老一条消息 id） */
  async listMessagesBefore(
    sessionId: string,
    beforeId: string,
    limit = 30,
  ): Promise<ChatMessage[]> {
    try {
      const rows = await queryMessages(sessionId, limit, Number(beforeId));
      return toChatMessages(rows);
    } catch {
      return [];
    }
  },

  /**
   * 删除会话（入参是后端 sessionId）。
   *
   * 前端 tab 用的是本地 id，远端 id 由 chatStore 通过 agentTurn 的映射解析后传进来——
   * 服务层不做「猜 id」的兜底，避免两个缓存表各说各话。
   */
  async deleteSession(remoteSessionId: string): Promise<void> {
    await deleteRemoteSession(remoteSessionId);
  },

  /** 重命名会话（入参是后端 sessionId） */
  async renameSession(remoteSessionId: string, title: string): Promise<void> {
    await renameRemoteSession(remoteSessionId, title);
  },

  /** 通知后端终止本轮生成（入参是后端 sessionId） */
  async cancelChat(remoteSessionId: string): Promise<boolean> {
    return cancelChat(remoteSessionId);
  },

  async sendMessage(input: SendMessageInput): Promise<{ messageId: string }> {
    const messageId = `msg-${crypto.randomUUID()}`;
    const controller = new AbortController();
    abortControllers.set(input.sessionId, controller);

    const run = async () => {
      try {
        let remoteId = remoteSessions.get(input.sessionId);
        if (!remoteId) {
          remoteId = await createSession(input.agentId, getAuthUserId());
          remoteSessions.set(input.sessionId, remoteId);
        }

        let text = "";
        await chatStream(
          {
            agentId: input.agentId,
            userId: getAuthUserId(),
            sessionId: remoteId,
            message: input.content,
            terminalSessionId: undefined,
          },
          (event: SSEEvent) => {
            if (event.event === "text") {
              const next = event.fullText ?? text + (event.content ?? "");
              const delta = next.startsWith(text) ? next.slice(text.length) : next;
              text = next;
              if (delta) deltaBus.emit(input.sessionId, { id: messageId, delta, done: false });
              return;
            }
            if (event.event === "error") {
              deltaBus.emit(input.sessionId, {
                id: messageId,
                delta: `\n\n> ${userFacingMessage(event.content, "本轮回复失败，请稍后重试")}`,
                done: true,
              });
              return;
            }
            if (event.event === "done") {
              deltaBus.emit(input.sessionId, { id: messageId, delta: "", done: true });
            }
          },
          controller.signal,
        );
      } catch (error) {
        const message = controller.signal.aborted
          ? ""
          : `\n\n> ${userFacingMessage(error instanceof Error ? error.message : "", "AI 服务暂时不可用，请稍后重试")}`;
        deltaBus.emit(input.sessionId, { id: messageId, delta: message, done: true });
      } finally {
        abortControllers.delete(input.sessionId);
      }
    };

    void run();
    return { messageId };
  },

  onMessageDelta(sessionId: string, cb: (delta: StreamDelta) => void): Unsubscribe {
    return deltaBus.on(sessionId, cb);
  },

  async stopGeneration(sessionId: string): Promise<void> {
    abortControllers.get(sessionId)?.abort();
    abortControllers.delete(sessionId);
  },

  async optimizePrompt(input: PromptOptimizeInput): Promise<PromptOptimizeResult> {
    const optimized = await enhancePrompt(input);
    return { optimized, notes: [] };
  },

  /* ---------------- 审批 ---------------- */

  async decideApproval(): Promise<void> {
    /* 审批由 Agent 流内的 tool_call 驱动，后端暂未提供决策回传接口 */
  },

  onApprovalRequested(cb: (request: ApprovalRequest) => void): Unsubscribe {
    return approvalBus.on("approval", cb);
  },
};
