import { memo, type ReactNode } from "react";
import { Icon } from "../ui/Icon";

import { cn } from "../../utils/cn";
import { TextShimmer } from "./TextShimmer";
import "./FlowRow.css";

/**
 * 24px 单行披露行（对齐 DeepSeek Harness 的 DisclosureRow）。
 *
 * <p>结构固定为：`[16px 图标位] 间隔 6 [标题] 间隔 8 [2×2 分隔点] 间隔 8 [摘要]`。
 * 悬浮时图标淡出、同一格里换成 chevron——不额外占位，不会让整行跳动。
 *
 * <p>整行只有一级透明底，没有卡片、没有描边；层级全靠字号 / 字重 / 墨色区分：
 * 标题走 `--xl-fg`，摘要走 `--xl-fg-muted`，时间 / 计数走 `--xl-fg-dim`。
 */
export const FlowRow = memo(function FlowRow({
  icon,
  title,
  summary,
  running = false,
  open,
  expandable,
  keepSummaryWhenOpen = false,
  onToggle,
  accessory,
  children,
  className,
  titleClassName,
}: {
  icon: ReactNode;
  title: string;
  /** 折叠时标题右侧的摘要；展开后可选择保留或隐藏 */
  summary?: ReactNode;
  /** 执行中：整行文字走流光 */
  running?: boolean;
  open: boolean;
  expandable: boolean;
  keepSummaryWhenOpen?: boolean;
  onToggle: () => void;
  /** 标题右侧、披露区之外的独立动作 */
  accessory?: ReactNode;
  children?: ReactNode;
  className?: string;
  titleClassName?: string;
}) {
  /* 箭头方向：收起朝右（可展开），展开朝下 */
  const leading = open ? (
    <Icon
      name="chevron-down"
      className="xl-flow__chevron xl-flow__chevron-open"
    />
  ) : (
    <>
      <span className="xl-flow__icon-idle">{icon}</span>
      {expandable && (
        <Icon
          name="chevron-right"
          className="xl-flow__chevron xl-flow__chevron-hover"
        />
      )}
    </>
  );

  return (
    <div className={cn("xl-flow", className)} data-open={open || undefined}>
      <div className="xl-flow__header">
        <div
          className="xl-flow__row"
          data-expandable={expandable || undefined}
          role={expandable ? "button" : undefined}
          tabIndex={expandable ? 0 : undefined}
          aria-expanded={expandable ? open : undefined}
          onClick={expandable ? onToggle : undefined}
          onKeyDown={
            expandable
              ? (event) => {
                  if (event.key !== "Enter" && event.key !== " ") return;
                  event.preventDefault();
                  onToggle();
                }
              : undefined
          }
        >
          <span className="xl-flow__leading">{leading}</span>

          <TextShimmer active={running} className="xl-flow__body">
            <span className={cn("xl-flow__title", titleClassName)}>{title}</span>
            {summary && (!open || keepSummaryWhenOpen) ? (
              <>
                <span className="xl-flow__sep" aria-hidden />
                <span className="xl-flow__summary">{summary}</span>
              </>
            ) : null}
          </TextShimmer>
        </div>
        {accessory ? (
          <span className="xl-flow__accessory">{accessory}</span>
        ) : null}
      </div>

      {open && children}
    </div>
  );
});
