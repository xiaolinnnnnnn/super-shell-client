import type { ChatMessage } from "../../types/chat";
import { cn } from "../../utils/cn";
import { formatClock } from "../../utils/format";
import { MarkdownView } from "./MarkdownView";
import { MessageActions } from "./MessageActions";

interface MessageItemProps {
  message: ChatMessage;
  isLastAssistant: boolean;
  onRetry: () => void;
  onRollback: () => void;
}

export function MessageItem({
  message,
  isLastAssistant,
  onRetry,
  onRollback,
}: MessageItemProps) {
  const assistant = message.role === "assistant";
  const streaming = message.status === "streaming" || message.status === "queued";
  const createdAt = formatClock(new Date(message.createdAt));

  return (
    <article
      className={cn("xl-msg", assistant ? "xl-msg--ai" : "xl-msg--user")}
      data-status={message.status}
    >
      {assistant && (
        <span className="xl-msg__avatar" aria-hidden>
          <i className="codicon codicon-sparkle" />
        </span>
      )}

      <div className="xl-msg__content">
        {assistant ? (
          message.content ? (
            <MarkdownView content={message.content} />
          ) : (
            <div className="xl-msg__typing" aria-label="正在生成">
              <span />
              <span />
              <span />
            </div>
          )
        ) : (
          <p className="xl-msg__text xl-selectable">{message.content}</p>
        )}

        <div className="xl-msg__footer">
          <span className="xl-msg__meta">
            {message.status === "awaiting-approval" && (
              <span className="xl-badge xl-badge--warning">等待审批</span>
            )}
            {message.status === "stopped" && (
              <span className="xl-badge">已停止</span>
            )}
            {message.status === "error" && (
              <span className="xl-badge xl-badge--error">生成失败</span>
            )}
            {streaming && message.status === "streaming" && (
              <span className="xl-msg__live" aria-hidden />
            )}
            <span className="xl-mono">{createdAt}</span>
            {assistant && message.model && (
              <span className="xl-ellipsis">{message.model}</span>
            )}
          </span>

          {message.content && (
            <MessageActions
              message={message}
              canRetry={isLastAssistant}
              onRetry={onRetry}
              onRollback={onRollback}
            />
          )}
        </div>
      </div>
    </article>
  );
}
