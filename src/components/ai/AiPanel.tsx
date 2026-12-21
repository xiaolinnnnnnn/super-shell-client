import { memo, useEffect, useRef } from "react";
import { Icon } from "../ui/Icon";

import { api } from "../../services/api";
import type { ChatSession } from "../../types/chat";
import { useApprovalStore } from "../../stores/approvalStore";
import { useChatStore } from "../../stores/chatStore";
import { toast } from "../../stores/toastStore";
import { cn } from "../../utils/cn";
import { IconButton, TabIndicator } from "../ui";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { SessionHistoryDrawer } from "./SessionHistoryDrawer";
import "./AiPanel.css";

/**
 * AI 辅助栏。宽度由工作台以 CSS 变量 `--xl-aux-w` 下发（同 VS Code part 容器），
 * 拖拽分界线不重建消息列表——流式输出时列表本身已经很便宜了。
 */
export const AiPanel = memo(function AiPanel() {
  const sessions = useChatStore((state) => state.sessions);
  const openTabIds = useChatStore((state) => state.openTabIds);
  const activeSessionId = useChatStore((state) => state.activeSessionId);
  const historyOpen = useChatStore((state) => state.historyOpen);
  const setHistoryOpen = useChatStore((state) => state.setHistoryOpen);
  const newSession = useChatStore((state) => state.newSession);
  const openTab = useChatStore((state) => state.openTab);
  const closeTab = useChatStore((state) => state.closeTab);
  const tabsRef = useRef<HTMLDivElement>(null);

  /* tab 顺序即 openTabIds 顺序；会话被真删时它已从 sessions 消失，这里自然收口 */
  const tabs = openTabIds
    .map((id) => sessions.find((session) => session.id === id))
    .filter((session): session is ChatSession => session !== undefined);

  /* 会话 / 模型 / 智能体由 App 的后端同步监测统一加载（前端先启动时后端恢复后自动补齐）；
   * 这里只接入审批事件：入队 → 标记消息等待中 → 高风险额外提示 */
  useEffect(() => {
    return api.onApprovalRequested((request) => {
      useApprovalStore.getState().enqueue(request);
      const waiting = useApprovalStore
        .getState()
        .pending.some((item) => item.id === request.id);
      if (!waiting) return;
      useChatStore.getState().markAwaiting(request.sessionId);
      if (request.risk === "high") {
        toast.warning("AI 请求执行高风险命令", request.command);
      }
    });
  }, []);

  // 切 tab 后把活动 tab 滚进视野（窄面板下 tab 条横向滚动）
  useEffect(() => {
    if (!activeSessionId) return;
    const node = tabsRef.current?.querySelector<HTMLElement>(
      `[data-session="${activeSessionId}"]`,
    );
    node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeSessionId]);

  return (
    <aside className="xl-ai" aria-label="AI 助手">
      <header className="xl-ai__header">
        <div
          ref={tabsRef}
          className="xl-ai__tabs"
          role="tablist"
          aria-label="会话标签"
          onKeyDown={(event) => {
            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
            const index = tabs.findIndex(
              (session) => session.id === activeSessionId,
            );
            if (index < 0) return;
            event.preventDefault();
            const step = event.key === "ArrowRight" ? 1 : -1;
            const next = tabs[(index + step + tabs.length) % tabs.length];
            void openTab(next.id);
            /* roving tabindex：焦点跟着选中项走，下次按方向键仍从当前标签继续 */
            tabsRef.current
              ?.querySelector<HTMLElement>(`[data-session="${next.id}"]`)
              ?.focus();
          }}
        >
          {tabs.map((session) => {
            const active = session.id === activeSessionId;
            return (
              <div
                key={session.id}
                data-session={session.id}
                role="tab"
                tabIndex={active ? 0 : -1}
                aria-selected={active}
                title={session.title}
                className={cn("xl-ai__tab", active && "is-active")}
                onClick={() => void openTab(session.id)}
                onKeyDown={(event) => {
                  /* 只处理落在标签本体上的按键；内部关闭按钮的 Enter/Space 交给它自己 */
                  if (event.target !== event.currentTarget) return;
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  void openTab(session.id);
                }}
                /* 中键关闭：与终端标签栏一致 */
                onAuxClick={(event) => {
                  if (event.button === 1) closeTab(session.id);
                }}
              >
                <span className="xl-ai__title xl-ellipsis">{session.title}</span>
                <button
                  type="button"
                  className="xl-ai__tab-close"
                  aria-label={`关闭会话窗口：${session.title}`}
                  title="关闭会话窗口（会话仍保留在历史中）"
                  onClick={(event) => {
                    event.stopPropagation();
                    closeTab(session.id);
                  }}
                >
                  <Icon name="close" aria-hidden />
                </button>
              </div>
            );
          })}
          <TabIndicator
            listRef={tabsRef}
            watch={`${activeSessionId}:${tabs.map((session) => session.id).join("|")}`}
          />
        </div>

        <div className="xl-ai__actions">
          <IconButton
            icon="history"
            label="历史会话"
            onClick={() => setHistoryOpen(true)}
          />
          <IconButton icon="add" label="新建对话" onClick={newSession} />
        </div>
      </header>

      <div className="xl-ai__body">
        <MessageList />
        <Composer />
        {historyOpen && <SessionHistoryDrawer />}
      </div>
    </aside>
  );
});
