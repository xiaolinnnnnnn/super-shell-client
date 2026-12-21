import { Icon } from "../ui/Icon";
interface ServerGroupHeaderProps {
  group: string;
  count: number;
  collapsed: boolean;
  onToggle: () => void;
}

export function ServerGroupHeader({
  group,
  count,
  collapsed,
  onToggle,
}: ServerGroupHeaderProps) {
  return (
    <button
      type="button"
      className="xl-server-group"
      aria-expanded={!collapsed}
      onClick={onToggle}
    >
      <Icon name={collapsed ? "chevron-right" : "chevron-down"} />
      <span className="xl-server-group__label">{group}</span>
      <span className="xl-server-group__count">{count}</span>
    </button>
  );
}
