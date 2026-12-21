import {
  chatOnce,
  chatStream,
  createSession,
  type SSEEvent,
} from "../services/api/http/agent";
import type { ChatMessage, ChatProcess, ToolCallTrace } from "../types/chat";
import { userFacingMessage } from "../utils/userMessage";

/**
 * 一轮 AI 对话的执行过程（流式优先，失败降级）。
 *
 * 后端契约（super-shell-server `AgentServiceController`）：
 * - POST /api/v1/create_session            { agentId, userId } → { sessionId }
 * - POST /api/v1/chat_stream               JSON 行事件流
 * - POST /api/v1/chat                      { content } 一次性返回
 *
 * 事件类型：text / tool_call / tool_result / step_end / done / error，
 * 另有 `: heartbeat` 注释行（解析层已忽略）。
 *
 * UI 只关心三件事：思考、工具调用、子 agent。后端没给的字段保持为空，
 * 折叠区据此自动隐藏，不编造内容。
 */

export interface AgentTurnOptions {
  /** 本地会话 id（用于 patch 时定位消息） */
  sessionId: string;
  /** 首次发送前需要拿到后端会话 id */
  ensureRemoteSession: () => Promise<string>;
  /**
   * 后端会话 id 一拿到就回调一次。
   *
   * <p>必须「一拿到就告诉调用方」，不能等本轮结束：用户在流式过程中关掉标签时，
   * store 需要这个 id 才能向后端发取消；等到结束再回填就已经晚了。
   */
  onRemoteSession?: (remoteSessionId: string) => void;
  agentId: string;
  userId: string;
  message: string;
  /** 当前终端会话，Agent 可通过它执行命令 */
  terminalSessionId?: string;
  /** 增量更新某条 assistant 消息 */
  patch: (updater: (message: ChatMessage) => ChatMessage) => void;
  /** 新建的消息 id（由调用方生成，便于先渲染骨架） */
  assistantId: string;
  signal: AbortSignal;
}

export interface AgentTurnResult {
  ok: boolean;
  /** 走了非流式降级 */
  fallback?: boolean;
  error?: string;
  /** 用户主动停止 */
  stopped?: boolean;
  /** 本轮实际使用的后端会话 id（供 store 回填 ChatSession.remoteId） */
  remoteSessionId?: string;
}

const now = () => Date.now();

/**
 * 正文分段表：段号 → 本段全文。
 *
 * <p>为什么用 Map 而不是数组：段号由后端分配、从 0 递增，但帧的到达顺序并不保证严格递增
 * （子 Agent 的事件是从另一个线程转发过来的）。数组遇到先到的 2 号会在 0/1 位置留下空洞，
 * 拼出来就是一堆 `undefined`；Map 只记真正到过的段，拼接时按段号排序即可。
 */
export type TextSegments = Map<number, string>;

/**
 * 应用一帧「带段号的正文」，返回拼接后的全文。
 *
 * <p>语义是**整段替换**：`segments[段号] = 本段全文`。这样：
 * <ul>
 *   <li>同一帧重复到达 → 覆盖同一个位置，正文不会翻倍；</li>
 *   <li>迟到的旧段帧 → 只会更新它自己那一段，不会把后一段顶掉；</li>
 *   <li>段与段之间不需要猜边界，前缀重合也不会串味。</li>
 * </ul>
 */
export function applyTextSegment(
  segments: TextSegments,
  segmentNo: number,
  fullText: string,
): string {
  if (fullText) segments.set(segmentNo, fullText);
  return joinTextSegments(segments);
}

/**
 * 按段号升序拼接各段正文。
 *
 * <p>段与段之间补一个空行：每一段是模型一次独立开口（工具调用前后的旁白 / 结论），
 * 如果首尾直接相接，下一段开头的 `##` / ``` 就会粘在上一段的句号后面，
 * Markdown 不再把它识别成标题或代码块——用户看到的就是「结论没有被渲染」。
 * 若前一段已以换行结尾、或后一段自己以换行开头，就不重复补。
 */
export function joinTextSegments(segments: TextSegments): string {
  let joined = "";
  for (const key of [...segments.keys()].sort((a, b) => a - b)) {
    const part = segments.get(key) ?? "";
    if (!part) continue;
    if (joined && !joined.endsWith("\n") && !part.startsWith("\n")) {
      joined += "\n\n";
    }
    joined += part;
  }
  return joined;
}

/**
 * 把「新到的一段正文」并进已展示的正文（**旧后端兼容路径**，没有段号时才用）。
 *
 * <p>为什么只作兜底：后端每个 `text` 事件带的 `fullText` 是**本步从 0 开始**的累计值，
 * 一轮对话里模型会分多步作答，于是同一帧既可能是「本步的正常增量」，
 * 也可能是「新一步从 0 开始」。仅靠文本前缀无法可靠区分：
 * <ul>
 *   <li>新一步的开头恰好与已有内容相同 → 被当成「旧帧回放」丢掉（正文缺字）；</li>
 *   <li>新一步的开头与已有内容差几个字 → 被当成「新一段」直接拼接（同一段出现两遍）。</li>
 * </ul>
 * 真实事故就是这么来的。现在后端会下发 `segmentNo`，走 {@link applyTextSegment} 整段替换；
 * 这里保留一份保守实现，只为应对未升级的后端。
 */
export function mergeStreamedText(current: string, next: string): string {
  if (!next) return current;
  if (!current) return next;
  if (next === current) return current;
  /* 正常增量：新全文以已展示内容为前缀 */
  if (next.startsWith(current)) return next;
  /* 旧帧回放：当前内容以新全文为前缀（要求有足够长度，避免单字巧合） */
  if (next.length >= 4 && current.startsWith(next)) return current;
  /* 新一步的正文：接着往下写 */
  return current + next;
}

/** 就地改 process，避免每处都展开整个对象 */
function editProcess(
  message: ChatMessage,
  edit: (process: ChatProcess) => ChatProcess,
): ChatProcess {
  const base: ChatProcess = message.process ?? {
    thinking: "",
    thinkingActive: false,
    tools: [],
    subAgents: [],
    step: { current: 0 },
    startedAt: now(),
  };
  return edit(base);
}

function upsertTool(
  tools: ToolCallTrace[],
  id: string,
  next: Partial<ToolCallTrace> & { name?: string },
): ToolCallTrace[] {
  const index = tools.findIndex((tool) => tool.id === id);
  if (index === -1) {
    return [
      ...tools,
      {
        id,
        name: next.name ?? "工具",
        status: next.status ?? "running",
        startedAt: now(),
        ...next,
      },
    ];
  }
  const copy = [...tools];
  copy[index] = { ...copy[index], ...next };
  return copy;
}

export async function runAgentTurn(options: AgentTurnOptions): Promise<AgentTurnResult> {
  const {
    agentId,
    userId,
    message,
    terminalSessionId,
    patch,
    signal,
  } = options;

  let sawText = false;
  let failed: string | null = null;
  /** 本轮正文分段表：后端带 segmentNo 时按段整段替换，见 applyTextSegment */
  const segments: TextSegments = new Map();

  const handle = (event: SSEEvent) => {
    switch (event.event) {
      case "text": {
        sawText = true;
        /* 后端每帧给的是"本段完整文本"，fullText 为段内累计 */
        const next = event.fullText ?? event.content ?? "";
        /*
         * 先算好再 patch：分段表是这一轮的局部状态，必须在 updater 之外更新，
         * 避免 updater 被重复执行时把同一段算两遍。
         */
        const segmentNo = event.segmentNo;
        const merged =
          typeof segmentNo === "number" ? applyTextSegment(segments, segmentNo, next) : null;
        patch((current) => ({
          ...current,
          status: "streaming",
          content: merged ?? mergeStreamedText(current.content, next),
          process: editProcess(current, (process) => ({
            ...process,
            thinkingActive: false,
          })),
        }));
        break;
      }
      case "thinking": {
        /* 深度思考：后端逐段下发，这里直接追加，前端就是"逐字显现" */
        const piece = event.content ?? "";
        if (!piece) break;
        patch((current) => ({
          ...current,
          status: "streaming",
          process: editProcess(current, (process) => {
            /* 防御：同一段思考被回放时不要重复追加 */
            if (
              piece.length >= 8 &&
              process.thinking.endsWith(piece)
            ) {
              return { ...process, thinkingActive: true };
            }
            return {
              ...process,
              thinking: process.thinking + piece,
              thinkingActive: true,
            };
          }),
        }));
        break;
      }
      case "sub_agent": {
        const name = event.agentName;
        if (!name) break;
        const id = `agent-${name}`;
        patch((current) => ({
          ...current,
          status: "streaming",
          process: editProcess(current, (process) => ({
            ...process,
            subAgents: [
              ...process.subAgents.filter((agent) => agent.id !== id),
              {
                id,
                name,
                status:
                  event.status === "dispatched" || event.status === "running"
                    ? "running"
                    : event.status === "error"
                      ? "error"
                      : "done",
              },
            ],
          })),
        }));
        break;
      }
      case "tool_call": {
        const id = event.toolCallId ?? `tool-${now()}`;
        patch((current) => ({
          ...current,
          status: "streaming",
          process: editProcess(current, (process) => ({
            ...process,
            thinkingActive: true,
            tools: upsertTool(process.tools, id, {
              name: event.toolName ?? "工具",
              status: event.status === "error" ? "error" : "running",
              args: event.toolArgs,
            }),
          })),
        }));
        break;
      }
      case "tool_result": {
        const id = event.toolCallId ?? "";
        patch((current) => ({
          ...current,
          process: editProcess(current, (process) => ({
            ...process,
            tools: process.tools.map((tool) =>
              tool.id === id
                ? {
                    ...tool,
                    status: event.status === "success" ? "success" : "error",
                    result: event.content ?? tool.result,
                    finishedAt: now(),
                  }
                : tool,
            ),
          })),
        }));
        break;
      }
      case "step_end": {
        const info = event.stepInfo;
        patch((current) => ({
          ...current,
          process: editProcess(current, (process) => ({
            ...process,
            step: {
              current: info?.currentStep ?? process.step.current,
              max: info?.maxSteps ?? process.step.max,
            },
          })),
        }));
        break;
      }
      case "done": {
        /* 用户点了停止：后端会以 stopReason=cancelled / userStopped=true 收尾 */
        const cancelled =
          event.stopReason === "cancelled" ||
          event.result?.stopReason === "cancelled" ||
          event.result?.userStopped === true;
        patch((current) => ({
          ...current,
          status: cancelled ? "stopped" : "done",
          cancelled: cancelled || current.cancelled,
          content: current.content || event.content || "",
          process: editProcess(current, (process) => ({
            ...process,
            thinkingActive: false,
            finishedAt: now(),
            stopReason: event.stopReason ?? event.result?.stopReason,
          })),
        }));
        break;
      }
      case "error": {
        failed = userFacingMessage(event.content, "对话失败，请稍后重试");
        patch((current) => ({
          ...current,
          status: "error",
          process: editProcess(current, (process) => ({
            ...process,
            thinkingActive: false,
            finishedAt: now(),
          })),
        }));
        break;
      }
      default:
        break;
    }
  };

  const payloadFor = (remoteSessionId: string) => ({
    agentId,
    userId,
    sessionId: remoteSessionId,
    message,
    terminalSessionId,
  });

  /** 本次用到的后端会话 id：拿到就记在外部作用域，所有返回分支都能带上 */
  let remoteSessionId: string | undefined;

  try {
    remoteSessionId = await options.ensureRemoteSession();
    options.onRemoteSession?.(remoteSessionId);
    await chatStream(payloadFor(remoteSessionId), handle, signal);
    if (signal.aborted) return { ok: false, stopped: true, remoteSessionId };
    if (failed) return { ok: false, error: failed, remoteSessionId };
    if (!sawText) {
      /* 连接成功但没有任何内容：按失败处理，交给降级分支兜底 */
      throw new Error("流式响应为空");
    }
    return { ok: true, remoteSessionId };
  } catch (error) {
    if (signal.aborted) return { ok: false, stopped: true, remoteSessionId };

    /* 已经输出过内容：保留现有文本，只标记中断，不再整段重来 */
    if (sawText) {
      patch((current) => ({
        ...current,
        status: "error",
        process: editProcess(current, (process) => ({
          ...process,
          thinkingActive: false,
          finishedAt: now(),
        })),
      }));
      return {
        ok: false,
        error: userFacingMessage(
          error instanceof Error ? error.message : "",
          "连接中断，请稍后重试",
        ),
      };
    }

    /* 流式完全不可用 → 降级为普通会话 */
    try {
      remoteSessionId = await options.ensureRemoteSession();
      const reply = await chatOnce(payloadFor(remoteSessionId));
      patch((current) => ({
        ...current,
        status: "done",
        content: reply,
        process: editProcess(current, (process) => ({
          ...process,
          thinkingActive: false,
          finishedAt: now(),
          fallback: true,
        })),
      }));
      return { ok: true, fallback: true, remoteSessionId };
    } catch (fallbackError) {
      const reason = userFacingMessage(
        fallbackError instanceof Error ? fallbackError.message : "",
        "AI 服务暂时不可用，请稍后重试",
      );
      patch((current) => ({
        ...current,
        status: "error",
        process: editProcess(current, (process) => ({
          ...process,
          thinkingActive: false,
          finishedAt: now(),
        })),
      }));
      return { ok: false, error: reason };
    }
  }
}

/** 远端会话 id 缓存：一个本地会话对应后端一个 sessionId（后端重启后自动重建） */
const remoteSessions = new Map<string, string>();

export function getRemoteSession(localId: string): string | undefined {
  return remoteSessions.get(localId);
}

export function rememberRemoteSession(localId: string, remoteId: string): void {
  remoteSessions.set(localId, remoteId);
}

/** 会话被删除后清掉映射，避免「重新打开一个同 id 的草稿」时命中已死的后端会话 */
export function forgetRemoteSession(localId: string): void {
  remoteSessions.delete(localId);
}

export async function ensureRemoteSession(
  localId: string,
  agentId: string,
  userId: string,
): Promise<string> {
  const existing = remoteSessions.get(localId);
  if (existing) return existing;
  const created = await createSession(agentId, userId);
  remoteSessions.set(localId, created);
  return created;
}

/**
 * 丢弃本地会话与后端会话的绑定，并直接向后端新建一个会话。
 *
 * <p>用于「后端说这个 sessionId 不存在」的场景：服务重启后 ADK 会话已失效，
 * 或历史会话被清理。此时继续用旧 id 只会一路报错，换一个新的才能继续聊。
 */
export async function replaceRemoteSession(
  localId: string,
  agentId: string,
  userId: string,
): Promise<string> {
  forgetRemoteSession(localId);
  const created = await createSession(agentId, userId);
  remoteSessions.set(localId, created);
  return created;
}
