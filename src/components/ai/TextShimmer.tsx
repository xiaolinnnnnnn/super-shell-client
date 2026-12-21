import { memo, type ReactNode } from "react";
import { cn } from "../../utils/cn";
import "./TextShimmer.css";

/**
 * 执行中的"掠过式"流光文字（对齐 DeepSeek Harness 的 TextShimmer）。
 *
 * <p>旧实现用 `background-position` 驱动 `background-clip: text`，
 * 每一帧都要重绘文字位图，长文本 / 低配机器上会明显掉帧，
 * 而且首尾色标不一致时循环会"跳一下"，看起来不像无限循环。
 *
 * <p>现在的做法是**两层文字**：底层是真实可选中文字（颜色正常），
 * 上层是一份同样的文字，装在一个 `transform: translateX()` 移动的
 * 遮罩里，只把一小段高光带扫过去。位移只走合成层，不动文字光栅，
 * 因此不会卡；两层位移方向相反，字形像素始终对齐。
 *
 * <p>动画用 `steps(48, end)`：把 1.5s 切成 48 格，既足够平滑，
 * 又避免每帧插值；`0% → 66.67%` 走完整趟，`66.67% → 100%` 静止，
 * 于是循环点落在"完全不可见"的状态上——真正的无缝无限循环。
 */
export const TextShimmer = memo(function TextShimmer({
  children,
  active = false,
  className,
}: {
  children: ReactNode;
  /** 只在"正在执行"时开启动画；静止时零成本 */
  active?: boolean;
  className?: string;
}) {
  return (
    <span className={cn("xl-shimmer", className)} data-active={active || undefined}>
      <span className="xl-shimmer__content">{children}</span>
      {active && (
        <span className="xl-shimmer__decoration" aria-hidden>
          <span className="xl-shimmer__sweep">
            <span className="xl-shimmer__content xl-shimmer__highlight">
              {children}
            </span>
          </span>
        </span>
      )}
    </span>
  );
});
