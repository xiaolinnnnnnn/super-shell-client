import type { ButtonHTMLAttributes } from "react";
import { cn } from "../../utils/cn";
import { Tooltip } from "./Tooltip";

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: string;
  label: string;
  size?: 16 | 24;
  active?: boolean;
  danger?: boolean;
  shortcut?: string;
  tooltipPlacement?: "top" | "bottom";
  spin?: boolean;
}

export function IconButton({
  icon,
  label,
  size = 16,
  active = false,
  danger = false,
  shortcut,
  tooltipPlacement = "bottom",
  spin = false,
  className,
  disabled,
  type = "button",
  ...rest
}: IconButtonProps) {
  return (
    <Tooltip label={label} shortcut={shortcut} placement={tooltipPlacement}>
      <button
        {...rest}
        type={type}
        aria-label={label}
        aria-pressed={active || undefined}
        disabled={disabled}
        className={cn(
          "xl-iconbtn",
          `xl-iconbtn--${size}`,
          active && "is-active",
          danger && "is-danger",
          className,
        )}
      >
        <i
          className={cn("codicon", `codicon-${icon}`, spin && "is-spinning")}
          aria-hidden
        />
      </button>
    </Tooltip>
  );
}
