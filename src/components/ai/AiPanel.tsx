import { useEffect, useRef } from "react";
import { api } from "../../utils/api";
import type { ChatSession } from "../../types/chat";
import { useApprovalStore } from "../../stores/approvalStore";
import { useChatStore } from "../../stores/chatStore";
import { toast } from "../../stores/toastStore";
import { useUiStore } from "../../stores/uiStore";
import { cn } from "../../utils/cn";
import { IconButton } from "../ui";
import { Composer } from "./Composer";
import { MessageList } from "./MessageList";
import { SessionHistoryDrawer } from "./SessionHistoryDrawer";
import "./AiPanel.css";

export function AiPanel({ width: widthOverride }: { width?: number }) {
  const width = useUiStore((state) => state.auxWidth);
  const sessions = useChatStore((state) => state.sessions);
  const openTabIds = useChatStore((state) => state.openTabIds);
  const activeSessionId = useChatStore((state) => state.activeSessionId);
  const historyOpen = useChatStore((state) => state.historyOpen);
  const setHistoryOpen = useChatStore((state) => state.setHistoryOpen);
  const newSession = useChatStore((state) => state.newSession);
  const openTab = useChatStore((state) => state.openTab);
  const closeTab = useChatStore((state) => state.closeTab);
  const init = useChatStore((state) => state.init);
  const tabsRef = useRef<HTMLDivElement>(null);

  /* tab 顺序即 openTabIds 顺序；会话被真删时它已从 sessions 消失，这里自然收口 */
  const tabs = openTabIds
    .map((id) => sessions.find((session) => session.id === id))
    .filter((session): session is ChatSession => session !== undefined);

  useEffect(() => {
    void init();
    // 审批请求统一在此接入：入队 → 标记消息等待中 → 高风险额外提示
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
  }, [init]);

  // 切 tab 后把活动 tab 滚进视野（窄面板下 tab 条横向滚动）
  useEffect(() => {
    if (!activeSessionId) return;
    const node = tabsRef.current?.querySelector<HTMLElement>(
      `[data-session="${activeSessionId}"]`,
    );
    node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [activeSessionId]);

  return (
    <aside
      className="xl-ai"
      style={{ width: widthOverride ?? width }}
      aria-label="AI 助手"
    >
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
                  <i className="codicon codicon-close" aria-hidden />
                </button>
              </div>
            );
          })}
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
}
