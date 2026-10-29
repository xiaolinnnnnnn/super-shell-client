import { useChatStore } from "../../stores/chatStore";
import { IconButton } from "../ui";

/** Composer 工具行：提示词优化（结果在输入框上方以对比卡展示） */
export function OptimizePromptButton() {
  const optimizing = useChatStore((state) => state.optimizing);
  const optimize = useChatStore((state) => state.optimize);

  return (
    <IconButton
      icon="sparkle"
      label={optimizing ? "正在优化提示词" : "优化提示词"}
      size={24}
      spin={optimizing}
      disabled={optimizing}
      onClick={() => void optimize()}
    />
  );
}
