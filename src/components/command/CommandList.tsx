import { useEffect, useRef } from "react";
import type { CommandItem } from "../../types/command";
import { cn } from "../../utils/cn";

export interface CommandRow {
  command: CommandItem;
  index: number;
}

export interface CommandGroup {
  category: string;
  rows: CommandRow[];
}

interface CommandListProps {
  listId: string;
  groups: CommandGroup[];
  activeIndex: number;
  onHover: (index: number) => void;
  onRun: (command: CommandItem) => void;
}

export function CommandList({
  listId,
  groups,
  activeIndex,
  onHover,
  onRun,
}: CommandListProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  return (
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label="命令列表"
      className="xl-palette__list xl-scroll"
    >
      {groups.length === 0 && (
        <div className="xl-palette__empty">没有匹配的命令</div>
      )}

      {groups.map((group) => (
        <div key={group.category} role="group" aria-label={group.category}>
          <div className="xl-palette__group" aria-hidden>
            {group.category}
          </div>
          {group.rows.map(({ command, index }) => (
            <button
              key={command.id}
              id={`${listId}-item-${index}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={index === activeIndex}
              data-index={index}
              className={cn(
                "xl-palette__item",
                index === activeIndex && "is-active",
              )}
              onMouseEnter={() => onHover(index)}
              onClick={() => onRun(command)}
            >
              {command.icon ? (
                <i
                  className={cn("codicon", `codicon-${command.icon}`)}
                  aria-hidden
                />
              ) : (
                <span className="xl-palette__icon-space" aria-hidden />
              )}
              <span className="xl-palette__item-label">{command.title}</span>
              {command.shortcut && (
                <kbd className="xl-kbd xl-palette__shortcut">
                  {command.shortcut}
                </kbd>
              )}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}
