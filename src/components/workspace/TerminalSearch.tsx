import { useEffect, useRef, useState } from "react";
import { IconButton } from "../ui";
import { terminalHandles } from "./terminalRegistry";

interface TerminalSearchProps {
  tabId: string;
  onClose: () => void;
}

export function TerminalSearch({ tabId, onClose }: TerminalSearchProps) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const find = (step: 1 | -1) => {
    const handle = terminalHandles.get(tabId);
    if (!handle || !query) return;
    if (step === 1) handle.findNext(query);
    else handle.findPrevious(query);
  };

  return (
    <div className="xl-terminal-search" role="search">
      <i className="codicon codicon-search" aria-hidden />
      <input
        ref={inputRef}
        value={query}
        placeholder="在终端中查找"
        aria-label="在终端中查找"
        onChange={(event) => {
          setQuery(event.target.value);
          if (event.target.value) {
            terminalHandles.get(tabId)?.findNext(event.target.value);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            find(event.shiftKey ? -1 : 1);
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            onClose();
          }
        }}
      />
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
        label="关闭搜索"
        shortcut="Esc"
        tooltipPlacement="top"
        onClick={onClose}
      />
    </div>
  );
}
