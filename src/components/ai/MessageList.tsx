import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";

import { useChatStore } from "../../stores/chatStore";
import { useApprovalStore } from "../../stores/approvalStore";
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
  const loadEarlier = useChatStore((state) => state.loadEarlier);
  const hasMore = useChatStore((state) =>
    state.activeSessionId ? Boolean(state.hasMoreHistory[state.activeSessionId]) : false,
  );
  const [loadingEarlier, setLoadingEarlier] = useState(false);
  const pending = useApprovalStore((state) => state.pending);

  const list = messages ?? EMPTY;
  const approvals = pending.filter(
    (request) => request.sessionId === sessionId,
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const [atBottom, setAtBottom] = useState(true);
  /** 最后一条 assistant 消息：从后往前找，避免每次 delta 都复制一份数组 */
  let lastAssistantId: string | undefined;
  for (let i = list.length - 1; i >= 0; i -= 1) {
    if (list[i].role === "assistant") {
      lastAssistantId = list[i].id;
      break;
    }
  }

  /* 回调只认 messageId：内联闭包会让旧消息也跟着重渲染（流式期间每秒几十次） */
  const handleRetry = useCallback(
    (messageId: string) => {
      void retry(messageId);
    },
    [retry],
  );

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

        {hasMore && list.length > 0 && (
          <button
            type="button"
            className="xl-messages__earlier"
            disabled={loadingEarlier}
            onClick={async () => {
              setLoadingEarlier(true);
              try {
                await loadEarlier();
              } finally {
                setLoadingEarlier(false);
              }
            }}
          >
            <Icon name={loadingEarlier ? "loading" : "history"} spin={loadingEarlier} />
            {loadingEarlier ? "正在加载…" : "加载更早的消息"}
          </button>
        )}

        {!loading && list.length === 0 && <ChatEmpty />}

        {list.map((message) => (
          <MessageItem
            key={message.id}
            message={message}
            isLastAssistant={message.id === lastAssistantId}
            onRetry={handleRetry}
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
          <Icon name="arrow-down" aria-hidden />
        </button>
      )}
    </div>
  );
}
