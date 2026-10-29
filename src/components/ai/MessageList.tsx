import { useEffect, useRef, useState } from "react";
import { useChatStore } from "../../stores/chatStore";
import { useApprovalStore } from "../../stores/approvalStore";
import { useUiStore } from "../../stores/uiStore";
import type { ChatMessage } from "../../types/chat";
import { ApprovalCard } from "./ApprovalCard";
import { ChatEmpty } from "./ChatEmpty";
import { MessageItem } from "./MessageItem";
import { Skeleton } from "../ui";

const EMPTY: ChatMessage[] = [];

export function MessageList() {
  const sessionId = useChatStore((state) => state.activeSessionId);
  const messages = useChatStore((state) =>
    state.activeSessionId ? state.messages[state.activeSessionId] : undefined,
  );
  const loading = useChatStore((state) => state.loading);
  const retry = useChatStore((state) => state.retry);
  const rollback = useChatStore((state) => state.rollback);
  const requestConfirm = useUiStore((state) => state.requestConfirm);
  const pending = useApprovalStore((state) => state.pending);

  const list = messages ?? EMPTY;
  const approvals = pending.filter(
    (request) => request.sessionId === sessionId,
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  const lastAssistantId = [...list]
    .reverse()
    .find((message) => message.role === "assistant")?.id;

  useEffect(() => {
    const node = scrollRef.current;
    if (!node || !atBottom) return;
    node.scrollTop = node.scrollHeight;
  }, [list, approvals.length, atBottom]);

  const scrollToBottom = () => {
    const node = scrollRef.current;
    if (!node) return;
    node.scrollTo({ top: node.scrollHeight, behavior: "smooth" });
    setAtBottom(true);
  };

  return (
    <div className="xl-messages">
      <div
        ref={scrollRef}
        className="xl-messages__scroll xl-scroll"
        onScroll={(event) => {
          const node = event.currentTarget;
          const distance =
            node.scrollHeight - node.scrollTop - node.clientHeight;
          setAtBottom(distance < 64);
        }}
      >
        {loading && list.length === 0 && (
          <div className="xl-messages__skeleton">
            {[0, 1, 2].map((index) => (
              <div className="xl-messages__skeleton-row" key={index}>
                <Skeleton width={72} height={9} />
                <Skeleton width="90%" height={10} />
                <Skeleton width="72%" height={10} />
              </div>
            ))}
          </div>
        )}

        {!loading && list.length === 0 && <ChatEmpty />}

        {list.map((message) => (
          <MessageItem
            key={message.id}
            message={message}
            isLastAssistant={message.id === lastAssistantId}
            onRetry={() => void retry(message.id)}
            onRollback={() =>
              requestConfirm({
                title: "回滚到此消息",
                message:
                  "该消息之后的内容会归档，当前会话从这条消息继续。此操作不可撤销。",
                confirmLabel: "回滚",
                tone: "danger",
                onConfirm: () => {
                  void rollback(message.id).then(() => {
                    document
                      .querySelector<HTMLTextAreaElement>(
                        ".xl-composer__textarea",
                      )
                      ?.focus();
                  });
                },
              })
            }
          />
        ))}

        {approvals.map((request) => (
          <ApprovalCard key={request.id} request={request} />
        ))}
      </div>

      {!atBottom && (
        <button
          type="button"
          className="xl-messages__to-bottom"
          aria-label="滚动到最新消息"
          onClick={scrollToBottom}
        >
          <i className="codicon codicon-arrow-down" aria-hidden />
        </button>
      )}
    </div>
  );
}
