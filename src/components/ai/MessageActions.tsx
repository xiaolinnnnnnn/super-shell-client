import { memo, useCallback } from "react";
import type { ChatMessage } from "../../types/chat";
import { IconButton } from "../ui";
import { toast } from "../../stores/toastStore";

interface MessageActionsProps {
  message: ChatMessage;
  canRetry: boolean;
  onRetry: () => void;
}

export const MessageActions = memo(function MessageActions({
  message,
  canRetry,
  onRetry,
}: MessageActionsProps) {
  const copy = useCallback(() => {
    void navigator.clipboard
      .writeText(message.content)
      .catch(() => toast.error("复制失败", "当前环境不允许访问剪贴板"));
  }, [message.content]);

  return (
    <div className="xl-msg__actions">
      <IconButton
        icon="copy"
        label="复制内容"
        tooltipPlacement="top"
        onClick={copy}
      />
      {canRetry && (
        <IconButton
          icon="refresh"
          label="重新生成"
          tooltipPlacement="top"
          onClick={onRetry}
        />
      )}
    </div>
  );
});
