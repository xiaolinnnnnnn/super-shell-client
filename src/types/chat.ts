/** AI 会话与消息 */

export type MessageRole = "user" | "assistant" | "system";

export type MessageStatus =
  | "queued"
  | "streaming"
  | "awaiting-approval"
  | "done"
  | "error"
  | "stopped";

/**
 * 工具执行状态。
 *
 * <p>`cancelled` 与 `error` 必须区分：用户点「停止」时被打断的工具**不是失败**，
 * 标成 error 会在折叠行里显示「失败」，把「我自己停的」误报成「工具出错了」。
 */
export type ToolStatus = "running" | "success" | "error" | "cancelled";

/** 工具调用轨迹（来自后端 tool_call / tool_result 事件） */
export interface ToolCallTrace {
  id: string;
  name: string;
  status: ToolStatus;
  /** 调用参数（后端当前不下发，留空） */
  args?: string;
  /** 执行结果（可能很长，展示时折叠） */
  result?: string;
  startedAt: number;
  finishedAt?: number;
}

/** 子智能体派发轨迹 */
export interface SubAgentTrace {
  id: string;
  name: string;
  /** `cancelled` = 用户中止，不是派发失败 */
  status: "running" | "done" | "error" | "cancelled";
}

/**
 * 一条回答的"过程"。
 *
 * 面向用户只保留三类信息：思考、工具调用、子 agent 派发；
 * 后端没给的数据保持为空，UI 自动隐藏，不做假数据。
 */
export interface ChatProcess {
  /** 深度思考正文（后端提供 reasoning 时才有） */
  thinking: string;
  /** 思考是否仍在进行（驱动折叠标题的流光提示） */
  thinkingActive: boolean;
  tools: ToolCallTrace[];
  subAgents: SubAgentTrace[];
  /** ReAct 步数 */
  step: { current: number; max?: number };
  startedAt: number;
  finishedAt?: number;
  /** 终止原因（后端 stopReason） */
  stopReason?: string;
  /** 流式不可用、本次走了普通会话 */
  fallback?: boolean;
}

export interface ChatMessage {
  id: string;
  /** 用户主动终止了这一轮（后端 stopReason=cancelled / userStopped） */
  cancelled?: boolean;
  sessionId: string;
  role: MessageRole;
  /** Markdown 文本 */
  content: string;
  status: MessageStatus;
  createdAt: string;
  model?: string;
  agentId?: string;
  approvalId?: string;
  /** 执行过程（思考 / 工具 / 子 agent），默认折叠展示 */
  process?: ChatProcess;
  meta?: {
    tokens?: number;
    latencyMs?: number;
    command?: string;
    serverId?: string;
  };
}

export interface ChatSession {
  /** 前端会话 id：历史会话 = 后端 chat_session.id；新建未发言的草稿 = 本地 `sess-*` */
  id: string;
  /**
   * 后端 chat_session.id。
   *
   * <p>为什么要有它：新建对话先是纯本地草稿（不发空会话去后台，避免库里堆空行），
   * 首条消息发出时才调 `create_session`，此后这个会话就有了两个身份。
   * 删除 / 重命名 / 拉历史消息一律用 `remoteId`；没有 `remoteId` 说明后端还没有这条记录，
   * 这些操作直接跳过，不要拿本地 id 去猜。
   */
  remoteId?: string;
  title: string;
  serverId?: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  pinned?: boolean;
}
