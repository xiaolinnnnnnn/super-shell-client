import type { CSSProperties, ReactNode } from "react";
import { cn } from "../../utils/cn";
import { squirclePath } from "../../utils/squircle";

interface SquircleProps {
  /** 固定宽高（px）：连续圆角路径按像素生成，仅用于固定尺寸的容器 */
  width: number;
  height: number;
  /** 圆角半径（px），会被夹到短边一半 */
  radius: number;
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
  ariaHidden?: boolean;
}

/**
 * 连续圆角容器（squircle）。
 *
 * <p>用 `clip-path: path(...)` 裁出超椭圆曲率；同时写入同值 `border-radius`
 * 作为不支持 `path()` 时的退化方案。只用于**固定尺寸、无焦点环**的装饰性底板
 * （图标底座、小卡片等）—— 焦点环 / 阴影需要保留的元素请用外层 wrapper 或
 * 直接使用圆角 token，避免被裁掉。
 */
export function Squircle({
  width,
  height,
  radius,
  children,
  className,
  style,
  ariaHidden = false,
}: SquircleProps) {
  const d = squirclePath(width, height, radius);
  const clipPath = d ? `path("${d}")` : undefined;
  return (
    <div
      className={cn("xl-squircle", className)}
      aria-hidden={ariaHidden || undefined}
      style={{
        width,
        height,
        borderRadius: radius,
        clipPath,
        WebkitClipPath: clipPath,
        ...style,
      }}
    >
      {children}
    </div>
  );
}
