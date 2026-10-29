import type { ReactNode } from "react";
import { cn } from "../../utils/cn";
import type { ConnectionStatus } from "../../types/server";

interface StatusDotProps {
  status: ConnectionStatus;
  className?: string;
  label?: string;
}

export function StatusDot({ status, className, label }: StatusDotProps) {
  return (
    <span
      className={cn("xl-dot", `xl-dot--${status}`, className)}
      role="img"
      aria-label={label ?? status}
    />
  );
}

interface BadgeProps {
  children: ReactNode;
  tone?: "default" | "accent" | "warning" | "error" | "success";
  className?: string;
}

export function Badge({ children, tone = "default", className }: BadgeProps) {
  return (
    <span className={cn("xl-badge", `xl-badge--${tone}`, className)}>
      {children}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="xl-kbd">{children}</kbd>;
}

export function Skeleton({
  width = "100%",
  height = 12,
  className,
}: {
  width?: number | string;
  height?: number;
  className?: string;
}) {
  return (
    <span
      className={cn("xl-skeleton", className)}
      style={{ width, height }}
      aria-hidden
    />
  );
}

interface EmptyStateProps {
  icon: string;
  title: string;
  description?: string;
  children?: ReactNode;
  compact?: boolean;
  className?: string;
}

export function EmptyState({
  icon,
  title,
  description,
  children,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div className={cn("xl-empty", compact && "xl-empty--compact", className)}>
      <i className={cn("codicon", `codicon-${icon}`)} aria-hidden />
      <p className="xl-empty__title">{title}</p>
      {description && <p className="xl-empty__desc">{description}</p>}
      {children && <div className="xl-empty__actions">{children}</div>}
    </div>
  );
}
