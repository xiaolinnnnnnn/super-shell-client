import type { CSSProperties, ReactNode } from "react";
import { Tooltip } from "../ui";
import { Icon } from "../ui/Icon";
import { cn } from "../../utils/cn";

interface ActivityBarItemProps {
  icon: string;
  label: string;
  active?: boolean;
  disabled?: boolean;
  shortcut?: string;
  badge?: ReactNode;
  onClick?: () => void;
  style?: CSSProperties;
}

export function ActivityBarItem({
  icon,
  label,
  active = false,
  disabled = false,
  shortcut,
  badge,
  onClick,
  style,
}: ActivityBarItemProps) {
  return (
    <Tooltip label={label} shortcut={shortcut} placement="bottom">
      <button
        type="button"
        aria-label={label}
        aria-pressed={active || undefined}
        aria-disabled={disabled || undefined}
        disabled={disabled}
        className={cn("xl-activitybar__item", active && "is-active")}
        onClick={onClick}
        style={style}
      >
        <Icon name={icon} />
        {badge}
      </button>
    </Tooltip>
  );
}
