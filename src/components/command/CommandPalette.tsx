import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { CommandItem } from "../../types/command";
import { useUiStore } from "../../stores/uiStore";
import { buildCommands } from "../../utils/commands";
import {
  CommandList,
  type CommandGroup,
  type CommandRow,
} from "./CommandList";
import "./CommandPalette.css";

/** 模糊匹配：直接命中 > 顺序子序列命中 */
function fuzzyScore(text: string, query: string): number {
  if (!query) return 1;
  const target = text.toLowerCase();
  const needle = query.toLowerCase();
  const direct = target.indexOf(needle);
  if (direct >= 0) return 1000 - direct;

  let cursor = 0;
  let score = 0;
  let streak = 0;
  for (const char of needle) {
    const at = target.indexOf(char, cursor);
    if (at < 0) return -1;
    streak = at === cursor ? streak + 1 : 0;
    score += 10 + streak - Math.min(6, at - cursor);
    cursor = at + 1;
  }
  return score;
}

export function CommandPalette() {
  const overlay = useUiStore((state) => state.overlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const open = overlay === "command";

  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  // 打开瞬间按当前 store 状态重建命令
  const commands = useMemo(() => (open ? buildCommands() : []), [open]);

  const filtered = useMemo(() => {
    const keyword = query.trim();
    if (!keyword) return commands;
    return commands.filter(
      (command) =>
        fuzzyScore(command.title, keyword) >= 0 ||
        fuzzyScore(command.category, keyword) >= 0,
    );
  }, [commands, query]);

  const groups = useMemo<CommandGroup[]>(() => {
    const map = new Map<string, CommandRow[]>();
    filtered.forEach((command, index) => {
      const rows = map.get(command.category) ?? [];
      rows.push({ command, index });
      map.set(command.category, rows);
    });
    return [...map.entries()].map(([category, rows]) => ({ category, rows }));
  }, [filtered]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    triggerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    inputRef.current?.focus();
    const frame = window.requestAnimationFrame(() => {
      if (document.activeElement === document.body) inputRef.current?.focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      if (triggerRef.current && document.contains(triggerRef.current)) {
        triggerRef.current.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const close = () => closeOverlay();

  const run = (command: CommandItem) => {
    close();
    void command.run();
  };

  const move = (step: number) => {
    if (filtered.length === 0) return;
    setActiveIndex((current) => {
      const next = current + step;
      return (next + filtered.length) % filtered.length;
    });
  };

  return createPortal(
    <div
      className="xl-palette-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="xl-palette"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
      >
        <input
          ref={inputRef}
          role="combobox"
          aria-label="搜索命令"
          aria-expanded
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={
            filtered[activeIndex]
              ? `${listId}-item-${activeIndex}`
              : undefined
          }
          className="xl-palette__input"
          placeholder="输入命令，例如：连接、设置、分屏"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Tab") {
              // 模态面板：焦点留在搜索框，选项由 aria-activedescendant 描述
              event.preventDefault();
              return;
            }
            if (event.key === "ArrowDown") {
              event.preventDefault();
              move(1);
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              move(-1);
            } else if (event.key === "Enter") {
              event.preventDefault();
              const command = filtered[activeIndex];
              if (command) run(command);
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close();
            }
          }}
        />

        <CommandList
          listId={listId}
          groups={groups}
          activeIndex={activeIndex}
          onHover={setActiveIndex}
          onRun={run}
        />

        <footer className="xl-palette__footer">
          <span>
            <kbd className="xl-kbd">↑</kbd>
            <kbd className="xl-kbd">↓</kbd> 选择
          </span>
          <span>
            <kbd className="xl-kbd">Enter</kbd> 执行
          </span>
          <span>
            <kbd className="xl-kbd">Esc</kbd> 关闭
          </span>
          <span className="xl-palette__count">{filtered.length} 项</span>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
