import { memo } from "react";
import { cn } from "../../utils/cn";
import logo from "../../assets/logo.png";

interface BrandMarkProps {
  /** 边长（px），默认 20（标题栏尺寸） */
  size?: number;
  className?: string;
}

/* 品牌标志：使用应用新 logo（已裁去多余透明边距的 PNG），按 size 等比展示 */
export const BrandMark = memo(function BrandMark({
  size = 20,
  className,
}: BrandMarkProps) {
  return (
    <span
      className={cn("xl-brandmark", className)}
      aria-hidden
      style={{ width: size, height: size }}
    >
      <img
        src={logo}
        alt=""
        className="xl-brandmark__img"
        width={size}
        height={size}
        draggable={false}
      />
    </span>
  );
});
