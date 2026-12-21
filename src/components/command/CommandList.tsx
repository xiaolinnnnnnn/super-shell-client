import { useEffect, useRef, type ReactNode } from "react";
import type { CommandItem } from "../../types/command";
import { cn } from "../../utils/cn";
import { Icon } from "../ui/Icon";
import { matchRanges } from "../../utils/fuzzy";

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
  /** 当前关键字：用于把命中字符染成高亮（VS Code labelHighlights） */
  keyword: string;
  onHover: (index: number) => void;
  onRun: (command: CommandItem) => void;
}

/** 把命中区间切成 [普通文本, 高亮文本] 片段 */
function highlight(text: string, keyword: string): ReactNode {
  const ranges = matchRanges(text, keyword);
  if (ranges.length === 0) return text;

  const nodes: ReactNode[] = [];
  let cursor = 0;
  ranges.forEach((range, index) => {
    if (range.start > cursor) nodes.push(text.slice(cursor, range.start));
    nodes.push(
      <mark key={index} className="xl-palette__hit">
        {text.slice(range.start, range.end)}
      </mark>,
    );
    cursor = range.end;
  });
  if (cursor < text.length) nodes.push(text.slice(cursor));
  return nodes;
}

export function CommandList({
  listId,
  groups,
  activeIndex,
  keyword,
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
                <Icon name={command.icon} />
              ) : (
                <span className="xl-palette__icon-space" aria-hidden />
              )}
              <span className="xl-palette__item-label">
                {highlight(command.title, keyword)}
              </span>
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
