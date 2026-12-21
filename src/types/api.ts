/** API 契约：页面与 store 只依赖这一层，一期由 mock 实现，未来替换为 Java 服务 */

import type { AgentConfigInfo, AgentInfo, ModelConfigInput, ModelInfo, ModelTestResult, PromptOptimizeInput, PromptOptimizeResult } from "./ai";
import type { ApprovalDecision, ApprovalRequest } from "./approval";
import type { ChatMessage, ChatSession } from "./chat";
import type { ServerProfile } from "./server";

export interface ApiError {
  code: string;
  message: string;
  detail?: unknown;
}

export type Unsubscribe = () => void;

export interface ConnectionProbe {
  ok: boolean;
  latencyMs: number;
  message?: string;
}

export interface SendMessageInput {
  sessionId: string;
  content: string;
  modelId: string;
  agentId: string;
  serverId?: string;
}

export interface StreamDelta {
  id: string;
  delta: string;
  done: boolean;
}

export interface SuperShellApi {
  /* 服务器 */
  listServers(): Promise<ServerProfile[]>;
  saveServer(profile: ServerProfile): Promise<ServerProfile>;
  deleteServer(id: string): Promise<void>;
  testConnection(profile: ServerProfile): Promise<ConnectionProbe>;

  /** 建立 / 断开底层 SSH 连接（终端会话之外的生命周期） */
  connectServer(serverId: string): Promise<void>;
  disconnectServer(serverId: string): Promise<void>;

  /* 终端 */
  openTerminal(
    serverId: string,
    cols: number,
    rows: number,
  ): Promise<{ tabId: string }>;
  writeTerminal(tabId: string, data: string): Promise<void>;
  resizeTerminal(tabId: string, cols: number, rows: number): Promise<void>;
  closeTerminal(tabId: string): Promise<void>;
  onTerminalData(tabId: string, cb: (chunk: string) => void): Unsubscribe;
  /** 前台进程是否在运行：用于标签关闭确认与标签忙碌态 */
  onTerminalBusy(tabId: string, cb: (busy: boolean) => void): Unsubscribe;
  /** 终端彻底断开（闲置回收 / SSH 掉线 / 连续失败）：reason 可直接展示给用户 */
  onTerminalClosed(tabId: string, cb: (reason: string) => void): Unsubscribe;

  /* AI：模型配置与智能体绑定 */
  listModels(): Promise<ModelInfo[]>;
  saveModel(input: ModelConfigInput): Promise<ModelInfo>;
  deleteModel(id: string): Promise<void>;
  revealModelKey(id: string): Promise<string>;
  testModel(input: ModelConfigInput): Promise<ModelTestResult>;
  getAgentConfig(agentId?: string): Promise<AgentConfigInfo>;
  bindAgentModel(agentId: string, modelConfigId: string): Promise<AgentConfigInfo>;
  listAgents(): Promise<AgentInfo[]>;
  listSessions(query?: string): Promise<ChatSession[]>;
  listMessages(sessionId: string): Promise<ChatMessage[]>;
  /** 按游标加载更早的消息（beforeId = 当前最老一条消息的 id） */
  listMessagesBefore?(
    sessionId: string,
    beforeId: string,
    limit?: number,
  ): Promise<ChatMessage[]>;
  /** 删除会话（后端级联清理消息、里程碑、ADK 会话） */
  deleteSession?(sessionId: string): Promise<void>;
  /** 重命名会话 */
  renameSession?(sessionId: string, title: string): Promise<void>;
  sendMessage(input: SendMessageInput): Promise<{ messageId: string }>;
  onMessageDelta(
    sessionId: string,
    cb: (delta: StreamDelta) => void,
  ): Unsubscribe;
  stopGeneration(sessionId: string): Promise<void>;
  /** 通知后端终止本轮生成，返回是否真的有一轮被终止 */
  cancelChat?(sessionId: string): Promise<boolean>;
  optimizePrompt(input: PromptOptimizeInput): Promise<PromptOptimizeResult>;

  /* 审批 */
  decideApproval(
    id: string,
    decision: Exclude<ApprovalDecision, "expired">,
  ): Promise<void>;
  onApprovalRequested(cb: (request: ApprovalRequest) => void): Unsubscribe;
}
