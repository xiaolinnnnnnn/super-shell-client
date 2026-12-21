/**
 * AI Agent API（对齐 walissh-client-master `src/api/agent.ts`）
 *
 * - GET  /api/v1/query_ai_agent_config_list → AgentConfig[]
 * - POST /api/v1/create_session              → { sessionId }
 * - POST /api/v1/chat_stream                 → SSE 事件流
 *
 * SSE 采用"按空行分块 + data: 前缀"的解析，同时兼容后端直接输出单行 JSON 的旧实现。
 */
import { authHeaders, getApiBaseUrl, getAuthUserId, isSuccess, rawRequest } from "./client";
import { friendlyHttpStatus, userFacingMessage } from "../../../utils/userMessage";

const BASE = "/api/v1";

/**
 * 流式对话的「静默上限」：后端每 15 秒发一次 `: heartbeat`，
 * 60 秒没有任何字节就判定链路已断（休眠 / NAT 超时 / 中间设备回收），
 * 主动收尾避免前端永远卡在「正在生成」。
 */
const STREAM_STALL_TIMEOUT_MS = 60_000;

export interface AgentConfig {
  agentId: string;
  agentName: string;
  agentDesc: string;
  /** 当前用户绑定的模型配置 ID（后端 query_ai_agent_config_list 下发） */
  modelConfigId?: number | string | null;
  /** 当前用户是否已绑定可用模型 */
  modelReady?: boolean;
}

export interface SSEStepInfo {
  currentStep: number;
  maxSteps?: number;
  shouldContinue?: boolean;
  totalToolCalls?: number;
  summary?: string;
}

export type SSEEventName =
  | "status"
  | "text"
  | "thinking"
  | "tool_call"
  | "tool_result"
  | "sub_agent"
  | "done"
  | "error"
  | "step_end";

export interface SSEEvent {
  event: SSEEventName;
  stage?: string;
  content?: string;
  /** 本段累计文本（后端每帧下发全量时使用） */
  fullText?: string;
  /**
   * 正文段落号（text 事件）。
   *
   * <p>后端每步的 `fullText` 都是「本段从 0 开始」的累计值，同一轮里模型会分多段作答，
   * 所以必须靠这个段号判断边界：`segments[segmentNo] = fullText` 整段替换，
   * 幂等且与到达顺序无关。缺省表示旧版后端，客户端退化为前缀合并。
   */
  segmentNo?: number;
  toolCallId?: string;
  toolName?: string;
  toolArgs?: string;
  /** 子智能体名称（sub_agent 事件） */
  agentName?: string;
  status?: string;
  stepInfo?: SSEStepInfo;
  totalSteps?: number;
  totalToolCalls?: number;
  stopReason?: string;
  timestamp?: number;
  /** done 事件携带的执行统计（后端 ReActResultDTO 的精简版） */
  result?: {
    totalSteps?: number;
    totalToolCalls?: number;
    maxStepsReached?: boolean;
    /** 用户主动终止 */
    userStopped?: boolean;
    stopReason?: string;
  };
}

export interface ChatStreamPayload {
  agentId: string;
  userId: string;
  sessionId?: string;
  message: string;
  terminalSessionId?: string;
}

/** 提示词增强请求参数 */
export interface EnhancePromptPayload {
  prompt: string;
  sessionId?: string;
  agentId?: string;
  terminalSessionId?: string;
}

/** 提示词增强超时：后端需要一次意图识别 + 一次优化模型调用，留足 60 秒 */
const ENHANCE_PROMPT_TIMEOUT_MS = 60_000;

export async function queryAgents(): Promise<AgentConfig[]> {
  const response = await rawRequest<AgentConfig[]>(
    "GET",
    `${BASE}/query_ai_agent_config_list`,
  );
  if (!isSuccess(response.code) || !response.data) {
    throw new Error(userFacingMessage(response.info, "查询智能体列表失败"));
  }
  return response.data;
}

export async function createSession(
  agentId: string,
  userId = getAuthUserId(),
): Promise<string> {
  const response = await rawRequest<{ sessionId: string }>(
    "POST",
    `${BASE}/create_session`,
    { agentId, userId },
  );
  if (!isSuccess(response.code) || !response.data) {
    throw new Error(userFacingMessage(response.info, "创建会话失败"));
  }
  return response.data.sessionId;
}

function emitParsed(raw: string, onEvent: (event: SSEEvent) => void): void {
  const trimmed = raw.trim();
  if (!trimmed) return;
  try {
    const parsed = JSON.parse(trimmed) as SSEEvent;
    if (parsed && typeof parsed.event === "string") onEvent(parsed);
  } catch {
    // 非 JSON 片段（心跳 / 注释）忽略
  }
}

function consumeBlock(block: string, onEvent: (event: SSEEvent) => void): void {
  const trimmed = block.trim();
  if (!trimmed || trimmed.startsWith(":")) return;
  if (trimmed.startsWith("{")) {
    emitParsed(trimmed, onEvent);
    return;
  }
  const payload = trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (payload) emitParsed(payload, onEvent);
}


/** 历史会话列表（chat_session 表） */
export interface SessionRow {
  id: string;
  agentId?: string;
  userId?: string;
  title?: string;
  messageCount?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** 历史消息（chat_message 表） */
export interface MessageRow {
  id: number | string;
  sessionId: string;
  role: string;
  content: string;
  toolName?: string;
  toolCallId?: string;
  createdAt?: string;
}

export async function querySessions(
  userId = "default",
  agentId?: string,
  limit = 20,
): Promise<SessionRow[]> {
  const response = await rawRequest<SessionRow[]>(
    "GET",
    `${BASE}/session_list`,
    undefined,
    { userId, agentId, limit },
  );
  /*
   * 成功但 data 为空 = 用户真的没有历史会话；非成功码 = 查询失败。
   * 两者必须分开：把失败悄悄变成空列表，界面就会显示「暂无历史会话」，
   * 用户会以为数据丢了，实际只是服务没起来。
   */
  if (!isSuccess(response.code)) {
    throw new Error(userFacingMessage(response.info, "查询会话列表失败"));
  }
  return response.data ?? [];
}

/** 增强提示词：后端结合会话上下文、意图识别与用户绑定模型输出优化后的提示词 */
export async function enhancePrompt(payload: EnhancePromptPayload): Promise<string> {
  const response = await rawRequest<string>(
    "POST",
    `${BASE}/enhance_prompt`,
    {
      prompt: payload.prompt,
      sessionId: payload.sessionId,
      agentId: payload.agentId,
      terminalSessionId: payload.terminalSessionId,
    },
    undefined,
    undefined,
    ENHANCE_PROMPT_TIMEOUT_MS,
  );
  if (!isSuccess(response.code) || typeof response.data !== "string" || !response.data.trim()) {
    throw new Error(userFacingMessage(response.info, "提示词优化失败，请稍后重试"));
  }
  return response.data;
}

/** 终止指定会话正在进行的生成（幂等：没有进行中的对话也返回成功） */
export async function cancelChat(sessionId: string): Promise<boolean> {
  const response = await rawRequest<void>(
    "POST",
    `${BASE}/chat_cancel`,
    undefined,
    { sessionId },
  );
  if (!isSuccess(response.code)) {
    throw new Error(userFacingMessage(response.info, "终止对话失败"));
  }
  return response.info.includes("已终止");
}

/** 删除会话（后端级联清理消息 / 里程碑 / ADK 会话） */
export async function deleteSession(sessionId: string): Promise<void> {
  const response = await rawRequest<void>(
    "POST",
    `${BASE}/delete_session`,
    undefined,
    { sessionId },
  );
  if (!isSuccess(response.code)) {
    throw new Error(userFacingMessage(response.info, "删除会话失败"));
  }
}

/** 重命名会话 */
export async function renameSession(sessionId: string, title: string): Promise<void> {
  const response = await rawRequest<void>(
    "POST",
    `${BASE}/rename_session`,
    undefined,
    { sessionId, title },
  );
  if (!isSuccess(response.code)) {
    throw new Error(userFacingMessage(response.info, "重命名会话失败"));
  }
}

export async function queryMessages(
  sessionId: string,
  limit = 100,
  beforeId?: number,
): Promise<MessageRow[]> {
  const response = await rawRequest<MessageRow[]>(
    "GET",
    `${BASE}/session_messages`,
    undefined,
    { sessionId, limit, beforeId },
  );
  if (!isSuccess(response.code)) {
    throw new Error(userFacingMessage(response.info, "查询会话消息失败"));
  }
  return response.data ?? [];
}

export async function chatStream(
  payload: ChatStreamPayload,
  onEvent: (event: SSEEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const response = await fetch(`${getApiBaseUrl()}${BASE}/chat_stream`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream, application/json",
      "Cache-Control": "no-cache",
      ...authHeaders(),
    },
    body: JSON.stringify(payload),
    signal,
  });

  if (!response.ok) {
    throw new Error(friendlyHttpStatus(response.status));
  }
  if (!response.body) throw new Error("服务返回数据异常，请稍后重试");

  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";
  let finished = false;

  const dispatch = (event: SSEEvent) => {
    if (event.event === "done" || event.event === "error") finished = true;
    onEvent(event);
  };

  /**
   * 卡死看门狗：后端在推理/工具执行期间每 15 秒发一条 `: heartbeat` 注释，
   * 只要还有心跳就说明链路活着。超过 60 秒一个字节都没收到，说明连接已被
   * 中间设备丢掉（笔记本休眠、NAT 超时）。不主动收尾的话前端会永远停在
   * 「正在生成」，用户再发消息也被挡住 —— 看起来就是「AI 会话断了」。
   */
  let lastChunkAt = Date.now();
  const watchdog = window.setInterval(() => {
    if (finished) return;
    if (Date.now() - lastChunkAt < STREAM_STALL_TIMEOUT_MS) return;
    finished = true;
    try {
      void reader.cancel();
    } catch {
      // 已关闭
    }
    dispatch({
      event: "error",
      content: "连接已超时，本轮回复已中断，可重试或点「继续」。",
      stopReason: "timeout",
    });
  }, 5_000);

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      lastChunkAt = Date.now();
      buffer += decoder.decode(value, { stream: true });
      buffer = buffer.replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        consumeBlock(buffer.slice(0, boundary), dispatch);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
      }

      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (line.trim().startsWith("{")) emitParsed(line, dispatch);
      }
    }

    consumeBlock(buffer, dispatch);
    if (!finished) {
      dispatch({
        event: "error",
        content: "连接已中断，本轮回复未完成，请重试。",
        stopReason: "disconnected",
      });
    }
  } finally {
    window.clearInterval(watchdog);
    reader.releaseLock();
  }
}

/** 非流式对话（降级路径）：一次性返回最终回复 */
export async function chatOnce(
  payload: ChatStreamPayload,
): Promise<string> {
  const response = await rawRequest<{ content: string }>(
    "POST",
    `${BASE}/chat`,
    payload,
  );
  if (!isSuccess(response.code) || !response.data) {
    throw new Error(userFacingMessage(response.info, "对话失败"));
  }
  return response.data.content ?? "";
}
