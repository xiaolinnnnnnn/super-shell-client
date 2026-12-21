/**
 * SSH 终端 API + 轮询传输层
 *
 * 后端契约对齐 walissh-client-master `src/api/terminal.ts`：
 *   POST /api/v1/ssh/terminal/open   { connectionId, cols, rows } → { sessionId, initialOutput }
 *   POST /api/v1/ssh/terminal/write  { sessionId, input }
 *   GET  /api/v1/ssh/terminal/read   ?sessionId → { output }
 *   POST /api/v1/ssh/terminal/resize { sessionId, cols, rows }
 *   POST /api/v1/ssh/terminal/close  ?sessionId
 *
 * 轮询是后端的既有能力（SSH 输出缓冲在服务端），前端在传输层做三件事：
 * 1. 50ms 轮询 + 连续错误阈值判定断连；
 * 2. 输入 10ms 合批，减少请求往返；
 * 3. 监听者出现前的输出先入缓冲，避免"打开终端的第一屏丢失"。
 */
import { get, post } from "./client";
import { userFacingMessage } from "../../../utils/userMessage";
import type { Unsubscribe } from "../../../types/api";

const BASE = "/api/v1/ssh/terminal";
const POLL_INTERVAL = 50;
const INPUT_FLUSH_MS = 10;
const DISCONNECT_MARKER = "[连接已断开]";
const ERROR_THRESHOLD = 3;

export interface TerminalExecResponse {
  output: string;
}

export interface TerminalOpenResponse {
  sessionId: string;
  connectionId: string;
  initialOutput: string;
}

interface TerminalSessionState {
  id: string;
  connectionId: string;
  listeners: Set<(chunk: string) => void>;
  busyListeners: Set<(busy: boolean) => void>;
  /** 断开监听：终端彻底不可用时通知上层（标签置灰 + 提示 + 可选自动重连） */
  closedListeners: Set<(reason: string) => void>;
  pending: string;
  /** 后端输出游标：读多少算多少，不会因为多读者丢数据 */
  cursor: number;
  timer: number | null;
  errors: number;
  closed: boolean;
  inputQueue: string;
  flushTimer: number | null;
}

class HttpTerminalTransport {
  private sessions = new Map<string, TerminalSessionState>();

  async open(
    connectionId: string,
    cols: number,
    rows: number,
  ): Promise<{ tabId: string; initialOutput: string }> {
    const data = await post<TerminalOpenResponse>(`${BASE}/open`, {
      connectionId,
      cols,
      rows,
    });
    const state: TerminalSessionState = {
      id: data.sessionId,
      connectionId,
      listeners: new Set(),
      busyListeners: new Set(),
      closedListeners: new Set(),
      pending: data.initialOutput ?? "",
      cursor: 0,
      timer: null,
      errors: 0,
      closed: false,
      inputQueue: "",
      flushTimer: null,
    };
    this.sessions.set(state.id, state);
    return { tabId: state.id, initialOutput: state.pending };
  }

  /** 一次性执行命令并取回输出（后端 /terminal/exec，不产生交互式回显） */
  async exec(tabId: string, command: string): Promise<string> {
    const data = await post<TerminalExecResponse>(`${BASE}/exec`, {
      sessionId: tabId,
      command,
    });
    return data.output ?? "";
  }

  write(tabId: string, input: string): void {
    const state = this.sessions.get(tabId);
    if (!state || state.closed) return;
    state.inputQueue += input;
    if (state.flushTimer !== null) return;
    state.flushTimer = window.setTimeout(() => {
      state.flushTimer = null;
      const payload = state.inputQueue;
      state.inputQueue = "";
      if (!payload || state.closed) return;
      void post<void>(`${BASE}/write`, { sessionId: state.id, input: payload }).catch(
        () => {
          this.emit(
            state,
            "\r\n\x1b[31m输入发送失败，请检查网络或重新连接\x1b[0m\r\n",
          );
        },
      );
    }, INPUT_FLUSH_MS);
  }

  resize(tabId: string, cols: number, rows: number): void {
    const state = this.sessions.get(tabId);
    if (!state || state.closed) return;
    void post<void>(`${BASE}/resize`, {
      sessionId: state.id,
      cols,
      rows,
    }).catch(() => {
      // 尺寸同步失败不影响输入输出
    });
  }

  async close(tabId: string): Promise<void> {
    const state = this.sessions.get(tabId);
    if (!state) return;
    this.stopPolling(state);
    state.closed = true;
    if (state.flushTimer !== null) window.clearTimeout(state.flushTimer);
    this.sessions.delete(tabId);
    await post<void>(`${BASE}/close`, undefined, { sessionId: state.id }).catch(
      () => {
        // 会话可能已由后端回收
      },
    );
  }

  onData(tabId: string, cb: (chunk: string) => void): Unsubscribe {
    const state = this.sessions.get(tabId);
    if (!state) return () => undefined;
    state.listeners.add(cb);
    if (state.pending) {
      const flush = state.pending;
      state.pending = "";
      cb(flush);
    }
    this.startPolling(state);
    return () => {
      state.listeners.delete(cb);
    };
  }

  onBusy(tabId: string, cb: (busy: boolean) => void): Unsubscribe {
    const state = this.sessions.get(tabId);
    if (!state) return () => undefined;
    state.busyListeners.add(cb);
    cb(false);
    return () => {
      state.busyListeners.delete(cb);
    };
  }

  /**
   * 订阅「终端已断开」。
   *
   * <p>两种来源都会走到这里：后端 `/read` 明确返回 state=closed（闲置回收 / SSH 掉线），
   * 以及连续轮询失败超过阈值。上层据此把标签置为已断开并提示用户。
   */
  onClosed(tabId: string, cb: (reason: string) => void): Unsubscribe {
    const state = this.sessions.get(tabId);
    if (!state) return () => undefined;
    state.closedListeners.add(cb);
    return () => {
      state.closedListeners.delete(cb);
    };
  }

  private startPolling(state: TerminalSessionState): void {
    if (state.timer !== null || state.closed) return;
    state.timer = window.setInterval(() => void this.poll(state), POLL_INTERVAL);
  }

  private stopPolling(state: TerminalSessionState): void {
    if (state.timer === null) return;
    window.clearInterval(state.timer);
    state.timer = null;
  }

  private async poll(state: TerminalSessionState): Promise<void> {
    if (state.closed) return;
    try {
      const data = await get<{ output: string; cursor?: number; state?: string; reason?: string }>(
        `${BASE}/read`,
        {
          sessionId: state.id,
          cursor: state.cursor,
        },
      );
      state.errors = 0;
      if (typeof data?.cursor === "number" && data.cursor > 0) {
        state.cursor = data.cursor;
      }
      /*
       * 后端明确告知会话已关闭（闲置回收 / SSH 掉线 / 用户关闭）：
       * 这是「连接已断开」，不是网络抖动，不能继续静默重试。
       */
      if (data?.state === "closed") {
        this.fail(state, userFacingMessage(data.reason, "连接已断开，请重新连接"));
        return;
      }
      const output = data?.output;
      if (!output) return;
      if (output.includes(DISCONNECT_MARKER)) {
        this.fail(state, "连接已断开");
        return;
      }
      this.emit(state, output);
    } catch (error) {
      state.errors += 1;
      const message = error instanceof Error ? error.message : "";
      if (message.includes("不存在") || message.includes("已关闭")) {
        this.fail(state, "连接已断开");
        return;
      }
      if (state.errors >= ERROR_THRESHOLD) {
        this.fail(state, "连接异常，请重新连接");
      }
    }
  }

  private emit(state: TerminalSessionState, chunk: string): void {
    if (state.listeners.size === 0) {
      state.pending += chunk;
      return;
    }
    for (const listener of state.listeners) listener(chunk);
  }

  private fail(state: TerminalSessionState, reason: string): void {
    if (state.closed) return;
    state.closed = true;
    this.stopPolling(state);
    for (const listener of state.busyListeners) listener(false);
    /*
     * 终端里打一行提示（保留原有体验），同时通知上层：
     * 标签要变成「已断开」、弹一次 toast、按设置决定要不要自动重连。
     * 三条缺一都会让用户觉得「它悄悄断了」。
     */
    this.emit(state, `\r\n\x1b[33m*** ${reason} ***\x1b[0m\r\n`);
    for (const listener of state.closedListeners) listener(reason);
  }
}

export const httpTerminal = new HttpTerminalTransport();
