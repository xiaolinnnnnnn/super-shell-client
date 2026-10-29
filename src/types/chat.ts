/** AI 会话与消息 */

export type MessageRole = "user" | "assistant" | "system";

export type MessageStatus =
  | "queued"
  | "streaming"
  | "awaiting-approval"
  | "done"
  | "error"
  | "stopped";

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: MessageRole;
  /** Markdown 文本 */
  content: string;
  status: MessageStatus;
  createdAt: string;
  model?: string;
  agentId?: string;
  approvalId?: string;
  meta?: {
    tokens?: number;
    latencyMs?: number;
    command?: string;
    serverId?: string;
  };
}

export interface ChatSession {
  id: string;
  title: string;
  serverId?: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  pinned?: boolean;
}
