/** API 契约：页面与 store 只依赖这一层，一期由 mock 实现，未来替换为 Java 服务 */

import type { AgentInfo, ModelInfo, PromptOptimizeResult } from "./ai";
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

export interface XlsshApi {
  /* 服务器 */
  listServers(): Promise<ServerProfile[]>;
  saveServer(profile: ServerProfile): Promise<ServerProfile>;
  deleteServer(id: string): Promise<void>;
  testConnection(profile: ServerProfile): Promise<ConnectionProbe>;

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

  /* AI */
  listModels(): Promise<ModelInfo[]>;
  listAgents(): Promise<AgentInfo[]>;
  listSessions(query?: string): Promise<ChatSession[]>;
  listMessages(sessionId: string): Promise<ChatMessage[]>;
  sendMessage(input: SendMessageInput): Promise<{ messageId: string }>;
  onMessageDelta(
    sessionId: string,
    cb: (delta: StreamDelta) => void,
  ): Unsubscribe;
  stopGeneration(sessionId: string): Promise<void>;
  optimizePrompt(text: string): Promise<PromptOptimizeResult>;
  rollbackSession(
    sessionId: string,
    messageId: string,
  ): Promise<{ archived: number }>;

  /* 审批 */
  decideApproval(
    id: string,
    decision: Exclude<ApprovalDecision, "expired">,
  ): Promise<void>;
  onApprovalRequested(cb: (request: ApprovalRequest) => void): Unsubscribe;
}
