import { useEffect, useRef } from "react";
import { motion } from "framer-motion";
import { DURATION_ENTER, EASE_STANDARD, SPRING_DEFAULT } from "../../utils/motion";
import { Icon } from "../ui/Icon";

import { createPortal } from "react-dom";
import { useExecStore } from "../../stores/execStore";
import { useServerStore } from "../../stores/serverStore";
import { cn } from "../../utils/cn";
import "./ExecDialog.css";

/**
 * 「执行命令」浮层。
 * 只做一件事：把一条命令交给后端执行，把输出原样摆出来。
 * 不做历史、不做自动补全——这些交互式终端里更合适。
 */
export function ExecDialog() {
  const open = useExecStore((state) => state.open);
  const serverId = useExecStore((state) => state.serverId);
  const command = useExecStore((state) => state.command);
  const output = useExecStore((state) => state.output);
  const running = useExecStore((state) => state.running);
  const error = useExecStore((state) => state.error);
  const setCommand = useExecStore((state) => state.setCommand);
  const run = useExecStore((state) => state.run);
  const close = useExecStore((state) => state.close);

  const server = useServerStore((state) =>
    state.servers.find((item) => item.id === serverId),
  );
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
      if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
        event.preventDefault();
        void run();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, close, run]);

  if (!open) return null;

  return createPortal(
    <motion.div
      className="xl-exec-backdrop"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: DURATION_ENTER, ease: EASE_STANDARD }}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <motion.div
        className="xl-exec"
        role="dialog"
        aria-modal="true"
        aria-label="执行命令"
        initial={{ opacity: 0, y: -8, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_DEFAULT}
      >
        <header className="xl-exec__header">
          <div className="xl-exec__title">
            <Icon name="terminal" aria-hidden />
            <span>执行命令</span>
            {server && (
              <span className="xl-exec__target">
                {server.username}@{server.host}
              </span>
            )}
          </div>
          <button
            type="button"
            className="xl-exec__close"
            aria-label="关闭"
            onClick={close}
          >
            <Icon name="close" aria-hidden />
          </button>
        </header>

        <div className="xl-exec__composer">
          <span className="xl-exec__prompt" aria-hidden>
            $
          </span>
          <input
            ref={inputRef}
            className="xl-exec__input"
            value={command}
            spellCheck={false}
            autoComplete="off"
            placeholder="uptime"
            onChange={(event) => setCommand(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                void run();
              }
            }}
          />
          <button
            type="button"
            className={cn("xl-exec__run", running && "is-running")}
            disabled={running || !command.trim()}
            onClick={() => void run()}
          >
            {running ? "执行中…" : "执行"}
          </button>
        </div>

        {error && (
          <p className="xl-exec__error" role="alert">
            <Icon name="error" aria-hidden />
            {error}
          </p>
        )}

        {output && <pre className="xl-exec__output xl-scroll">{output}</pre>}

        <footer className="xl-exec__footer">
          <span>
            <kbd className="xl-kbd">Enter</kbd> 执行
            <span className="xl-exec__dot">·</span>
            <kbd className="xl-kbd">Esc</kbd> 关闭
          </span>
        </footer>
      </motion.div>
    </motion.div>,
    document.body,
  );
}
