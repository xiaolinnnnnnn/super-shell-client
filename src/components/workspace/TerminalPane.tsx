import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import "@xterm/xterm/css/xterm.css";
import { api } from "../../utils/api";
import { readTerminalTheme } from "../../utils/terminalTheme";
import { useUiStore } from "../../stores/uiStore";
import { useTerminalStore } from "../../stores/terminalStore";
import { terminalHandles } from "./terminalRegistry";

interface TerminalPaneProps {
  tabId: string;
  active: boolean;
}

/**
 * xterm 实例只在本组件内创建/销毁；React 重渲染只更新 options，
 * 不重建实例，因此切换标签、切主题都不会丢 scrollback。
 */
export function TerminalPane({ tabId, active }: TerminalPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const theme = useUiStore((state) => state.theme);
  const fontSize = useUiStore((state) => state.settings.terminalFontSize);
  const fontFamily = useUiStore((state) => state.settings.terminalFontFamily);
  const setDirty = useTerminalStore((state) => state.setDirty);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const initial = useUiStore.getState();
    const term = new Terminal({
      fontFamily: initial.settings.terminalFontFamily,
      fontSize: initial.settings.terminalFontSize,
      lineHeight: 1.35,
      letterSpacing: 0,
      cursorBlink: true,
      scrollback: 5000,
      allowProposedApi: true,
      theme: readTerminalTheme(initial.theme),
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(new WebLinksAddon());

    term.open(host);
    termRef.current = term;

    const fit = () => {
      if (host.clientWidth === 0 || host.clientHeight === 0) return;
      try {
        fitAddon.fit();
        void api.resizeTerminal(tabId, term.cols, term.rows);
      } catch {
        // 容器尚未布局完成时 fit 会抛错，下一次 ResizeObserver 会重试
      }
    };
    fit();

    const unsubscribeData = api.onTerminalData(tabId, (chunk) =>
      term.write(chunk),
    );
    const unsubscribeBusy = api.onTerminalBusy(tabId, (busy) =>
      setDirty(tabId, busy),
    );
    const inputDisposable = term.onData((data) => {
      void api.writeTerminal(tabId, data);
    });

    // Ctrl+F：交给应用内搜索条，阻止浏览器/WebView 原生查找
    term.attachCustomKeyEventHandler((event) => {
      const mod = event.ctrlKey || event.metaKey;
      if (
        event.type === "keydown" &&
        mod &&
        !event.shiftKey &&
        !event.altKey &&
        event.key.toLowerCase() === "f"
      ) {
        event.preventDefault();
        window.dispatchEvent(
          new CustomEvent("xl:terminal-find", { detail: { tabId } }),
        );
        return false;
      }
      return true;
    });

    let fitTimer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(fitTimer);
      fitTimer = window.setTimeout(fit, 100);
    });
    observer.observe(host);

    terminalHandles.set(tabId, {
      focus: () => term.focus(),
      clear: () => term.clear(),
      copy: async () => {
        const selection = term.getSelection();
        if (selection) await navigator.clipboard.writeText(selection);
      },
      paste: async () => {
        const text = await navigator.clipboard.readText();
        if (text) await api.writeTerminal(tabId, text);
      },
      selectAll: () => term.selectAll(),
      findNext: (query) => searchAddon.findNext(query),
      findPrevious: (query) => searchAddon.findPrevious(query),
      fit,
    });

    return () => {
      window.clearTimeout(fitTimer);
      observer.disconnect();
      inputDisposable.dispose();
      unsubscribeData();
      unsubscribeBusy();
      terminalHandles.delete(tabId);
      term.dispose();
      termRef.current = null;
    };
  }, [tabId, setDirty]);

  useEffect(() => {
    if (termRef.current) {
      termRef.current.options.theme = readTerminalTheme(theme);
    }
  }, [theme]);

  useEffect(() => {
    if (!termRef.current) return;
    termRef.current.options.fontSize = fontSize;
    termRef.current.options.fontFamily = fontFamily;
    terminalHandles.get(tabId)?.fit();
  }, [fontFamily, fontSize, tabId]);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      terminalHandles.get(tabId)?.fit();
      terminalHandles.get(tabId)?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active, tabId]);

  return (
    <div
      ref={hostRef}
      className="xl-terminal"
      data-tab-id={tabId}
      aria-hidden={!active}
    />
  );
}
