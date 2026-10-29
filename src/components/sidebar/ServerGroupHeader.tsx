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
      <i
        className={
          collapsed
            ? "codicon codicon-chevron-right"
            : "codicon codicon-chevron-down"
        }
        aria-hidden
      />
      <span className="xl-server-group__label">{group}</span>
      <span className="xl-server-group__count">{count}</span>
    </button>
  );
}
