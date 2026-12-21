import { useEffect, useRef, useState } from "react";
import type { TerminalTab } from "../../types/terminal";
import { useTerminalStore } from "../../stores/terminalStore";
import { useUiStore } from "../../stores/uiStore";
import { acquireTerminal, getTerminal } from "../../services/terminal/registry";
import { needsPasteConfirm } from "../../services/terminal/terminalOptions";
import { TerminalContextMenu } from "./TerminalContextMenu";

interface TerminalPaneProps {
  tabId: string;
  active: boolean;
}

/**
 * 终端视图：只负责"把常驻实例挂到当前 DOM 宿主上"。
 *
 * xterm 实例由 services/terminal/registry 管理，生命周期跟随标签而不是组件：
 * 分组拖拽、标签切换都不会重建实例，scrollback 与运行中的输出保持连续。
 */
export function TerminalPane({ tabId, active }: TerminalPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const theme = useUiStore((state) => state.theme);
  const settings = useUiStore((state) => state.settings);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const tab = useTerminalStore((state) =>
    state.tabs.find((item) => item.id === tabId),
  );

  /* 挂载 / 搬家：同一实例 attach 到新宿主，卸载时只 detach 不 dispose */
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const ui = useUiStore.getState();
    const engine = acquireTerminal({
      tabId,
      settings: ui.settings,
      appearance: ui.theme,
      hooks: {
        onSearchRequest: () =>
          window.dispatchEvent(
            new CustomEvent("xl:terminal-find", { detail: { tabId } }),
          ),
        onContextMenu: (event) => setMenu({ x: event.clientX, y: event.clientY }),
        onPasteRequest: (text, send) => {
          const state = useUiStore.getState();
          if (!needsPasteConfirm(text)) {
            send();
            return;
          }
          const lines = text.split(/\r|\n/).length;
          state.requestConfirm({
            title: "粘贴到终端",
            message:
              lines > 1
                ? `剪贴板包含 ${lines} 行内容，粘贴后会逐行输入，最后一行不会自动执行。`
                : `剪贴板包含 ${text.length} 个字符，确认粘贴到当前终端？`,
            confirmLabel: "粘贴",
            onConfirm: send,
          });
        },
        onBusyChange: (busy) => {
          /* 标签忙碌态用于关闭确认（有前台进程时先问一句） */
          useTerminalStore.getState().setDirty(tabId, busy);
        },
        onDisconnected: (reason) => {
          /*
           * 终端断开：标签置为「已断开」+ 弹一次提示（需要时自动重连）。
           * 不做这件事的话用户只会看到输出停了，完全不知道连接已经没了。
           */
          useTerminalStore.getState().markDisconnected(tabId, reason);
        },
      },
    });
    engine.attach(host);
    /* 挂到新宿主后补一次聚焦，保证拖拽换组后键盘输入仍然直达终端 */
    if (active) requestAnimationFrame(() => engine.focus());
    return () => engine.detach();
    // active 只影响挂载时的聚焦；onChange 由下面的 effect 处理
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId]);

  useEffect(() => {
    getTerminal(tabId)?.updateSettings(settings);
  }, [settings, tabId]);

  useEffect(() => {
    getTerminal(tabId)?.updateAppearance(theme);
  }, [theme, tabId]);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      const engine = getTerminal(tabId);
      engine?.fit();
      engine?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [active, tabId]);

  useEffect(() => {
    if (menu && !tab) setMenu(null);
  }, [menu, tab]);

  return (
    <div className="xl-terminal" data-tab-id={tabId} aria-hidden={!active}>
      <div ref={hostRef} className="xl-terminal__host" />
      {menu && tab && (
        <TerminalContextMenu
          x={menu.x}
          y={menu.y}
          tab={tab as TerminalTab}
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
