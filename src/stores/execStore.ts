import { create } from "zustand";
import { httpTerminal } from "../services/api/http/terminal";
import { useServerStore } from "./serverStore";
import { useTerminalStore } from "./terminalStore";
import { useUiStore } from "./uiStore";
import { userFacingMessage } from "../utils/userMessage";

/**
 * 「执行命令」浮层：直接调后端 `/api/v1/ssh/terminal/exec`。
 *
 * 交互式终端已经能敲命令，这里补的是"一次性执行 + 只看输出"的场景：
 * 巡检、验证某个配置、贴一段现成命令，不需要 prompt 噪音。
 * 复用该服务器已建立的终端会话（会话 id 即标签 id），不额外开会话。
 */

interface ExecState {
  open: boolean;
  serverId: string | null;
  command: string;
  output: string;
  running: boolean;
  error: string | null;

  openFor: (serverId: string) => void;
  close: () => void;
  setCommand: (command: string) => void;
  run: () => Promise<void>;
}

/** 找该服务器已就绪的终端会话（http 模式下标签 id 就是后端 sessionId） */
function findSession(serverId: string): string | null {
  const { tabs } = useTerminalStore.getState();
  const tab = tabs.find(
    (item) => item.serverId === serverId && item.status === "ready",
  );
  return tab?.id ?? null;
}

export const useExecStore = create<ExecState>((set, get) => ({
  open: false,
  serverId: null,
  command: "",
  output: "",
  running: false,
  error: null,

  openFor: (serverId) =>
    set({ open: true, serverId, output: "", error: null, running: false }),

  close: () => set({ open: false, running: false }),

  setCommand: (command) => set({ command }),

  run: async () => {
    const { command, serverId } = get();
    if (!command.trim() || !serverId) return;

    if (useUiStore.getState().settings.apiMode !== "http") {
      set({ error: "当前为演示模式，请先在设置中切换到正式服务。" });
      return;
    }

    const sessionId = findSession(serverId);
    if (!sessionId) {
      set({ error: "请先双击该服务器建立连接，再执行命令。" });
      return;
    }

    set({ running: true, error: null });
    try {
      const output = await httpTerminal.exec(sessionId, command);
      set({
        running: false,
        output: output || "（命令已执行，没有输出）",
      });
    } catch (error) {
      set({
        running: false,
        error: userFacingMessage(
          error instanceof Error ? error.message : "",
          "命令执行失败，请检查连接状态后重试",
        ),
      });
    }
  },
}));

/** 供菜单 / 命令面板调用的快捷入口 */
export function openExecDialog(serverId: string): void {
  const server = useServerStore.getState().servers.find((item) => item.id === serverId);
  if (!server) return;
  useExecStore.getState().openFor(serverId);
}
