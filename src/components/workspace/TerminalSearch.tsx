import { useEffect, useRef, useState } from "react";
import { IconButton } from "../ui";
import { cn } from "../../utils/cn";
import { getTerminal } from "../../services/terminal/registry";
import type { SearchResultState } from "../../services/terminal/XtermEngine";

interface TerminalSearchProps {
  tabId: string;
  onClose: () => void;
}

/**
 * 终端查找条（VS Code simpleFindWidget + electerm term-search 的能力合集）：
 * 大小写 / 全词 / 正则三个开关，输入 150ms 防抖，右侧显示 n/m 匹配计数。
 * Alt+C / Alt+W / Alt+R 与 VS Code 一致（macOS 用 Cmd）。
 */
export function TerminalSearch({ tabId, onClose }: TerminalSearchProps) {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [result, setResult] = useState<SearchResultState>({
    resultIndex: -1,
    resultCount: 0,
  });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    const engine = getTerminal(tabId);
    if (!engine) return;
    return engine.onSearchResults(setResult);
  }, [tabId]);

  useEffect(() => {
    getTerminal(tabId)?.setSearchState({ caseSensitive, wholeWord, regex });
    const engine = getTerminal(tabId);
    if (!engine) return;
    const timer = window.setTimeout(() => {
      if (!query) {
        engine.clearSearch();
        setResult({ resultIndex: -1, resultCount: 0 });
        return;
      }
      engine.findNext(query);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [query, caseSensitive, wholeWord, regex, tabId]);

  useEffect(() => {
    return () => getTerminal(tabId)?.clearSearch();
  }, [tabId]);

  const find = (step: 1 | -1) => {
    const engine = getTerminal(tabId);
    if (!engine || !query) return;
    if (step === 1) engine.findNext(query);
    else engine.findPrevious(query);
  };

  const counter = query
    ? result.resultCount > 0
      ? `${result.resultIndex + 1}/${result.resultCount}`
      : "无结果"
    : "";

  return (
    <div className="xl-terminal-search" role="search" aria-label="终端查找">
      <input
        ref={inputRef}
        value={query}
        placeholder="在终端中查找"
        aria-label="在终端中查找"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          const mod = event.ctrlKey || event.metaKey;
          if (event.key === "Enter") {
            event.preventDefault();
            find(event.shiftKey ? -1 : 1);
            return;
          }
          if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
            return;
          }
          if (event.altKey && !mod) {
            const key = event.key.toLowerCase();
            if (key === "c") {
              event.preventDefault();
              setCaseSensitive((value) => !value);
            } else if (key === "w") {
              event.preventDefault();
              setWholeWord((value) => !value);
            } else if (key === "r") {
              event.preventDefault();
              setRegex((value) => !value);
            }
          }
        }}
      />

      <span className="xl-terminal-search__count" aria-live="polite">
        {counter}
      </span>

      <button
        type="button"
        className={cn("xl-terminal-search__toggle", caseSensitive && "is-active")}
        aria-pressed={caseSensitive}
        title="区分大小写 (Alt+C)"
        onClick={() => setCaseSensitive((value) => !value)}
      >
        Aa
      </button>
      <button
        type="button"
        className={cn("xl-terminal-search__toggle", wholeWord && "is-active")}
        aria-pressed={wholeWord}
        title="全词匹配 (Alt+W)"
        onClick={() => setWholeWord((value) => !value)}
      >
        ab
      </button>
      <button
        type="button"
        className={cn("xl-terminal-search__toggle", regex && "is-active")}
        aria-pressed={regex}
        title="使用正则表达式 (Alt+R)"
        onClick={() => setRegex((value) => !value)}
      >
        .*
      </button>

      <span className="xl-terminal-search__divider" aria-hidden />

      <IconButton
        icon="arrow-up"
        label="上一个匹配"
        shortcut="Shift+Enter"
        tooltipPlacement="top"
        onClick={() => find(-1)}
      />
      <IconButton
        icon="arrow-down"
        label="下一个匹配"
        shortcut="Enter"
        tooltipPlacement="top"
        onClick={() => find(1)}
      />
      <IconButton
        icon="close"
        label="关闭查找"
        shortcut="Esc"
        tooltipPlacement="top"
        onClick={onClose}
      />
    </div>
  );
}
