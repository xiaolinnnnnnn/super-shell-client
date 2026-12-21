/**
 * 会话状态的纯函数层（不依赖 React / zustand / 网络）。
 *
 * <p>放这里而不是塞进 store，是为了让这两件事能被单测卡住——它们都属于
 * 「界面显示得对不对」的根因，而且很容易被后续改动悄悄破坏：
 * <ol>
 *   <li>{@link settleProcess}：中止一轮时把执行过程定格，流光与计时必须停；</li>
 *   <li>{@link resolveRemoteId}：本地会话 → 后端会话 id 的唯一解析口。</li>
 * </ol>
 */
import type { ChatProcess, ChatSession } from "../types/chat";

/** 草稿会话的 id 前缀：这类 id 后端一定没有对应记录 */
export const DRAFT_SESSION_PREFIX = "sess-";

/**
 * 把「正在跑」的执行过程就地定格。
 *
 * <p>折叠区的流光与计时由 `running` 推导，而 `running` 又看 `thinkingActive` /
 * 工具状态 / 子智能体状态这几个不会自动归零的字段。用户点「停止」或关掉标签后，
 * 如果只把 message.status 改成 stopped，这些字段仍停在运行态 ——
 * 界面继续流光、计时继续往上走，用户看到的就是「我停了，但它还在跑」。
 *
 * <p>被打断的工具 / 子智能体标 `cancelled` 而不是 `error`：
 * 这是「我按的停止」，不是「工具执行失败」，两者在折叠行里必须能区分。
 *
 * @param process    当前过程快照
 * @param finishedAt 定格时间戳（毫秒）
 */
export function settleProcess(process: ChatProcess, finishedAt: number): ChatProcess {
  return {
    ...process,
    thinkingActive: false,
    finishedAt: process.finishedAt ?? finishedAt,
    stopReason: process.stopReason ?? "cancelled",
    tools: process.tools.map((tool) =>
      tool.status === "running"
        ? { ...tool, status: "cancelled", finishedAt: tool.finishedAt ?? finishedAt }
        : tool,
    ),
    subAgents: process.subAgents.map((agent) =>
      agent.status === "running" ? { ...agent, status: "cancelled" } : agent,
    ),
  };
}

/**
 * 本地会话 id 是否只存在于前端（还没在后端落过库）。
 *
 * <p>判据是前缀而不是"有没有 remoteId"：刚新建的草稿两个字段都没有，
 * 而历史会话从列表拉回来时 id 本身就是后端 id。
 */
export function isDraftSessionId(sessionId: string): boolean {
  return sessionId.startsWith(DRAFT_SESSION_PREFIX);
}

/**
 * 解析「这个会话在后端的 id」。
 *
 * <p>顺序：`session.remoteId` → external 映射（agentTurn 里那张
 * 「进程内新建的草稿 → 后端 id」表）→ 会话 id 自身。
 *
 * <p>历史会话的 id 就是后端 `chat_session.id`，可以直接用；纯本地草稿返回 undefined，
 * 调用方（删除 / 重命名 / 拉消息 / 取消）遇到 undefined 应当直接跳过，
 * 绝不能拿本地 id 去后端碰运气 —— 那会删错会话或者凭空 create 一个新的。
 */
export function resolveRemoteId(
  session: Pick<ChatSession, "id" | "remoteId">,
  mapped?: string,
): string | undefined {
  if (session.remoteId) return session.remoteId;
  if (mapped) return mapped;
  return isDraftSessionId(session.id) ? undefined : session.id;
}

/**
 * 这个错误是不是「后端会话已失效」。
 *
 * <p>后端 ADK 会话只存在内存里，服务重启后旧 sessionId 会撞 `Session not found`；
 * 历史会话被清理时同理。命中这类错误可以丢掉旧 id、换新会话重试一次，
 * 其余错误（模型鉴权、网络）重试没有意义。
 */
export function isSessionInvalidError(message?: string | null): boolean {
  if (!message) return false;
  return /session not found|会话不存在|会话已失效|会话已关闭|会话不存在或已关闭/i.test(
    message,
  );
}

/**
 * 这个会话该不该出现在「历史会话」列表里。
 *
 * <p>列表只认**数据库里真正存下来的会话**，两条判据都要满足：
 * <ol>
 *   <li>有后端 id（{@link resolveRemoteId}）——纯草稿不进列表，它只活在一个标签里；</li>
 *   <li>至少有 1 条消息 —— `create_session` 成功但首轮就失败/被关掉的空会话也不进，
 *       否则列表里会漂着一堆「新的对话 · 0 条消息」。</li>
 * </ol>
 *
 * <p>注意这里只管**列表**。右侧的会话标签栏仍然要用全部会话（含草稿），
 * 否则用户正在打字的那个新对话连标签都没有了。
 */
export function isListedSession(
  session: Pick<ChatSession, "id" | "remoteId" | "messageCount">,
  mapped?: string,
): boolean {
  return resolveRemoteId(session, mapped) !== undefined && session.messageCount > 0;
}
