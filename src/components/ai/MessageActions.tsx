import type { ChatMessage } from "../../types/chat";
import { IconButton } from "../ui";
import { toast } from "../../stores/toastStore";

interface MessageActionsProps {
  message: ChatMessage;
  canRetry: boolean;
  onRetry: () => void;
  onRollback: () => void;
}

export function MessageActions({
  message,
  canRetry,
  onRetry,
  onRollback,
}: MessageActionsProps) {
  return (
    <div className="xl-msg__actions">
      <IconButton
        icon="copy"
        label="复制内容"
        tooltipPlacement="top"
        onClick={() => {
          void navigator.clipboard
            .writeText(message.content)
            .then(() => toast.success("已复制消息内容"))
            .catch(() => toast.error("复制失败", "当前环境不允许访问剪贴板"));
        }}
      />
      {canRetry && (
        <IconButton
          icon="refresh"
          label="重新生成"
          tooltipPlacement="top"
          onClick={onRetry}
        />
      )}
      <IconButton
        icon="history"
        label="回滚到此消息"
        tooltipPlacement="top"
        onClick={onRollback}
      />
    </div>
  );
}
