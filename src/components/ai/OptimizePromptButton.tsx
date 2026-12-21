import { useChatStore } from "../../stores/chatStore";
import { cn } from "../../utils/cn";
import { Icon, Tooltip } from "../ui";
import { TextShimmer } from "./TextShimmer";

/** Composer 工具行：提示词优化（结果在输入框上方以对比卡展示） */
export function OptimizePromptButton() {
  const optimizing = useChatStore((state) => state.optimizing);
  const optimize = useChatStore((state) => state.optimize);
  const label = optimizing ? "正在优化提示词" : "优化提示词";

  return (
    <Tooltip label={label} placement="bottom">
      <button
        type="button"
        aria-label={label}
        disabled={optimizing}
        className={cn(
          "xl-iconbtn",
          "xl-iconbtn--24",
          "xl-optimize-btn",
          optimizing && "is-loading",
        )}
        onClick={() => void optimize()}
      >
        {/* 优化中复用执行过程的 TextShimmer 流光循环，不再旋转图标 */}
        <TextShimmer active={optimizing}>
          <Icon name="sparkle" />
        </TextShimmer>
      </button>
    </Tooltip>
  );
}
