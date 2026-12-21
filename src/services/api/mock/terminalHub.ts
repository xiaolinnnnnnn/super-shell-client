import type { Unsubscribe } from "../../../types/api";
import { MockShell, type ShellHostInfo } from "./mockShell";

interface Session {
  shell: MockShell;
  listeners: Set<(chunk: string) => void>;
  busyListeners: Set<(busy: boolean) => void>;
  pendingOutput: string[];
  lastBusy: boolean;
}

/**
 * 终端会话中枢：一期用 MockShell 驱动，未来由 Java 的 WebSocket 帧驱动，
 * 上层只依赖 api.onTerminalData / api.writeTerminal，不感知实现。
 */
class TerminalHub {
  private sessions = new Map<string, Session>();

  open(info: ShellHostInfo): string {
    const tabId = `term-${crypto.randomUUID()}`;
    const listeners = new Set<(chunk: string) => void>();
    const busyListeners = new Set<(busy: boolean) => void>();
    const session: Session = {
      shell: null as unknown as MockShell,
      listeners,
      busyListeners,
      pendingOutput: [],
      lastBusy: false,
    };

    session.shell = new MockShell(
      info,
      (chunk) => {
        if (listeners.size === 0) {
          session.pendingOutput.push(chunk);
          return;
        }
        listeners.forEach((listener) => listener(chunk));
      },
      (busy) => {
        session.lastBusy = busy;
        busyListeners.forEach((listener) => listener(busy));
      },
    );

    this.sessions.set(tabId, session);
    session.shell.start();
    return tabId;
  }

  write(tabId: string, data: string): void {
    this.sessions.get(tabId)?.shell.write(data);
  }

  onData(tabId: string, cb: (chunk: string) => void): Unsubscribe {
    const session = this.sessions.get(tabId);
    if (!session) return () => undefined;

    // 订阅前产生的输出（欢迎横幅）先补齐，避免首屏空白
    if (session.pendingOutput.length > 0) {
      const buffered = session.pendingOutput.join("");
      session.pendingOutput = [];
      queueMicrotask(() => cb(buffered));
    }
    session.listeners.add(cb);
    return () => session.listeners.delete(cb);
  }

  onBusy(tabId: string, cb: (busy: boolean) => void): Unsubscribe {
    const session = this.sessions.get(tabId);
    if (!session) return () => undefined;
    session.busyListeners.add(cb);
    queueMicrotask(() => cb(session.lastBusy));
    return () => session.busyListeners.delete(cb);
  }

  close(tabId: string): void {
    const session = this.sessions.get(tabId);
    if (!session) return;
    session.shell.dispose();
    session.listeners.clear();
    session.busyListeners.clear();
    this.sessions.delete(tabId);
  }
}

export const terminalHub = new TerminalHub();
