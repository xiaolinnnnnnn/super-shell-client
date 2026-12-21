import { memo, useCallback } from "react";
import { Icon } from "../ui/Icon";

import type { ChatMessage } from "../../types/chat";
import { cn } from "../../utils/cn";
import { formatClock } from "../../utils/format";
import { MarkdownView } from "./MarkdownView";
import { ProcessFold } from "./ProcessFold";
import { MessageActions } from "./MessageActions";
import { useChatStore } from "../../stores/chatStore";

interface MessageItemProps {
  message: ChatMessage;
  isLastAssistant: boolean;
  /* 回调按 id 接参而不是逐条新建闭包：流式 delta 一秒几十次，
   * 内联闭包会让 memo 失效，历史消息跟着全量重渲染（实测放大 6 倍）。 */
  onRetry: (messageId: string) => void;
}

function MessageItemView({
  message,
  isLastAssistant,
  onRetry,
}: MessageItemProps) {
  const assistant = message.role === "assistant";
  const streaming = message.status === "streaming" || message.status === "queued";
  const models = useChatStore((state) => state.models);
  const modelLabel =
    assistant && message.model
      ? models.find((model) => model.id === message.model)?.label
      : undefined;
  const createdAt = formatClock(new Date(message.createdAt));
  const retry = useCallback(() => onRetry(message.id), [onRetry, message.id]);

  return (
    <article
      className={cn("xl-msg", assistant ? "xl-msg--ai" : "xl-msg--user")}
      data-status={message.status}
    >
      <div className="xl-msg__content">
        {assistant && message.process && (
          <ProcessFold
            process={message.process}
            finished={
              message.status === "done" ||
              message.status === "error" ||
              message.status === "stopped"
            }
          />
        )}

        {assistant ? (
          message.content ? (
            <MarkdownView content={message.content} />
          ) : message.process ? (
            /* 过程折叠区已经在跑流光，不需要再叠三个点 */
            null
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

        {assistant && message.cancelled && (
          <div className="xl-msg__cancelled" role="status">
            <Icon name="circle-slash" aria-hidden />
            <span>对话已终止</span>
            <span className="xl-msg__cancelled-hint">
              上一轮的命令与模型输出已停止
            </span>
            {/* 一键续跑：后端会把「上一轮被中止」的上下文补进提示词，模型从中断处接着做 */}
            <button
              type="button"
              className="xl-msg__cancelled-resume"
              onClick={() => void useChatStore.getState().send("继续")}
            >
              继续
            </button>
          </div>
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
            {assistant && modelLabel && (
              <span className="xl-ellipsis">{modelLabel}</span>
            )}
          </span>

          {message.content && (
            <MessageActions
              message={message}
              canRetry={isLastAssistant}
              onRetry={retry}
            />
          )}
        </div>
      </div>
    </article>
  );
}

/** 流式输出时只有内容变化的那一条需要重渲染，其余消息命中 memo 直接跳过 */
export const MessageItem = memo(MessageItemView);
