import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import type { CommandItem } from "../../types/command";
import { SPRING_DEFAULT } from "../../utils/motion";
import { useUiStore } from "../../stores/uiStore";
import { buildCommands } from "../../utils/commands";
import { fuzzyScore, stripQueryPrefix } from "../../utils/fuzzy";
import { readJson, writeJson } from "../../utils/storage";
import { Icon } from "../ui/Icon";
import {
  CommandList,
  type CommandGroup,
  type CommandRow,
} from "./CommandList";
import "./CommandPalette.css";

/** 最近执行过的命令（VS Code CommandHistory）：只保留 UI 偏好，落在 localStorage */
const RECENT_KEY = "commands.recent";
const RECENT_LIMIT = 20;
const RECENT_GROUP = "最近使用";

export function CommandPalette() {
  const overlay = useUiStore((state) => state.overlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const open = overlay === "command";

  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  /** 最近执行过的命令 id（越靠前越新） */
  const [recent, setRecent] = useState<string[]>([]);

  // 打开瞬间按当前 store 状态重建命令
  const commands = useMemo(() => (open ? buildCommands() : []), [open]);

  /** 面板是命令选择器，`>` 前缀与 VS Code 一致：带上也能匹配 */
  const keyword = stripQueryPrefix(query);

  const recentRank = useMemo(() => {
    const rank = new Map<string, number>();
    recent.forEach((id, index) => rank.set(id, index));
    return rank;
  }, [recent]);

  /**
   * 排序对齐 VS Code quick pick：先按匹配分数降序，同分时最近使用优先，
   * 再退回命令注册顺序。空查询时全部同分，于是“最近使用”自然浮到最前。
   */
  const filtered = useMemo(() => {
    const ranked = commands
      .map((command, order) => ({
        command,
        order,
        score: keyword
          ? Math.max(
            fuzzyScore(command.title, keyword),
            fuzzyScore(command.category, keyword),
          )
          : 1,
      }))
      .filter((row) => row.score >= 0);

    ranked.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const rankA = recentRank.get(a.command.id) ?? Number.MAX_SAFE_INTEGER;
      const rankB = recentRank.get(b.command.id) ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      return a.order - b.order;
    });

    return ranked.map((row) => row.command);
  }, [commands, keyword, recentRank]);

  const groups = useMemo<CommandGroup[]>(() => {
    const map = new Map<string, CommandRow[]>();
    filtered.forEach((command, index) => {
      /* 空查询下历史命令单独成组，避免同一命令在其他分组里重复出现 */
      const category =
        !keyword && recentRank.has(command.id)
          ? RECENT_GROUP
          : command.category;
      const rows = map.get(category) ?? [];
      rows.push({ command, index });
      map.set(category, rows);
    });
    return [...map.entries()].map(([category, rows]) => ({ category, rows }));
  }, [filtered, keyword, recentRank]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    setRecent(readJson<string[]>(RECENT_KEY, []));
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

  /** 记录命令历史（VS Code CommandHistory.add） */
  const remember = (id: string) => {
    const next = [id, ...recent.filter((item) => item !== id)].slice(
      0,
      RECENT_LIMIT,
    );
    writeJson(RECENT_KEY, next);
    setRecent(next);
  };

  const run = (command: CommandItem) => {
    remember(command.id);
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
      <motion.div
        className="xl-palette"
        role="dialog"
        aria-modal="true"
        aria-label="命令面板"
        initial={{ opacity: 0, y: -8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_DEFAULT}
      >
        <div className="xl-palette__header">
          {/* 搜索框包在 8px 内边距的头部里：焦点环画在搜索框自身圆角上，不贴面板圆角 */}
          <div
            className="xl-palette__search"
            onClick={() => inputRef.current?.focus()}
          >
            <Icon name="search" aria-hidden />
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
          </div>
        </div>

        <CommandList
          listId={listId}
          groups={groups}
          activeIndex={activeIndex}
          keyword={keyword}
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
      </motion.div>
    </div>,
    document.body,
  );
}
