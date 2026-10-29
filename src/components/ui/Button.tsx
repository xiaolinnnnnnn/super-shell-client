import type { ButtonHTMLAttributes, ReactNode } from "react";
import { cn } from "../../utils/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
  icon?: string;
  children?: ReactNode;
  block?: boolean;
}

export function Button({
  variant = "secondary",
  size = "md",
  loading = false,
  icon,
  children,
  block = false,
  className,
  disabled,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      className={cn(
        "xl-btn",
        `xl-btn--${variant}`,
        `xl-btn--${size}`,
        block && "xl-btn--block",
        loading && "is-loading",
        className,
      )}
    >
      {loading ? (
        <i className="codicon codicon-loading xl-btn__spinner" aria-hidden />
      ) : (
        icon && <i className={cn("codicon", `codicon-${icon}`)} aria-hidden />
      )}
      {children && <span className="xl-btn__label">{children}</span>}
    </button>
  );
}
