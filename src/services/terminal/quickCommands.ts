import type { QuickCommand } from "../../types/quickCommand";
import { useTerminalStore } from "../../stores/terminalStore";
import { useServerStore } from "../../stores/serverStore";
import { getTerminal } from "./registry";
import { readClipboardText } from "./terminalOptions";

/** electerm 同款模板变量：{{clipboard}} {{time}} {{date}} {{host}} {{selection}} */
export async function renderCommandTemplate(
  text: string,
  context: { tabId: string },
): Promise<string> {
  const engine = getTerminal(context.tabId);
  const now = new Date();
  const state = useTerminalStore.getState();
  const tab = state.tabs.find((item) => item.id === context.tabId);
  const server = useServerStore
    .getState()
    .servers.find((item) => item.id === tab?.serverId);

  const replacements: Record<string, string> = {
    time: now.toLocaleTimeString("zh-CN", { hour12: false }),
    date: now.toLocaleDateString("zh-CN"),
    host: server?.host ?? "",
    selection: engine?.getSelection() ?? "",
  };

  if (text.includes("{{clipboard}}")) {
    replacements.clipboard = await readClipboardText();
  }

  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, key: string) =>
    key in replacements ? replacements[key] : match,
  );
}

/** 目标终端：默认当前活动标签；`runInAll` 时取同一分组内的全部就绪标签 */
export function resolveQuickCommandTabs(command: QuickCommand): string[] {
  const state = useTerminalStore.getState();
  const activePane = state.panes.find((pane) => pane.id === state.activePaneId);
  if (!activePane) return [];

  if (!command.runInAll) {
    return activePane.activeTabId ? [activePane.activeTabId] : [];
  }

  return activePane.tabIds.filter((tabId) => {
    const tab = state.tabs.find((item) => item.id === tabId);
    return Boolean(tab && tab.status === "ready");
  });
}

const LINE_DELAY_MS = 60;

/**
 * 执行快捷命令：按行发送，每行末尾补回车。
 *
 * 注意这里不模拟 `wait` / `prompt` 步骤（electerm 的完整步骤模型依赖读取终端输出流）；
 * 需要交互的场景直接用多行命令 + shell 自身逻辑即可，等后端提供输出事件后再扩展。
 */
export async function runQuickCommand(command: QuickCommand): Promise<number> {
  const tabIds = resolveQuickCommandTabs(command);
  let sent = 0;

  for (const tabId of tabIds) {
    const engine = getTerminal(tabId);
    if (!engine) continue;
    const rendered = await renderCommandTemplate(command.command, { tabId });
    const lines = rendered.split(/\r?\n/).filter((line) => line.trim().length > 0);
    engine.focus();
    for (let index = 0; index < lines.length; index += 1) {
      if (index > 0) {
        await new Promise((resolve) => window.setTimeout(resolve, LINE_DELAY_MS));
      }
      engine.sendInput(`${lines[index]}\r`);
    }
    sent += 1;
  }

  return sent;
}
