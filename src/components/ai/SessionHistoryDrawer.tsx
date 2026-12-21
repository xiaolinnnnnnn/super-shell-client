import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../ui/Icon";

import type { ChatSession } from "../../types/chat";
import { useChatStore } from "../../stores/chatStore";
import { useUiStore } from "../../stores/uiStore";
import { cn } from "../../utils/cn";
import { formatRelativeTime } from "../../utils/format";
import { isListedSession } from "../../utils/chatState";
import { Button, IconButton, Input, Menu, Skeleton, type MenuEntry } from "../ui";

interface MenuState {
  x: number;
  y: number;
  /** 打开菜单的按钮：菜单锚定其下方并跟随列表滚动 */
  anchor: HTMLElement | null;
  session: ChatSession;
}

function highlight(text: string, keyword: string) {
  const needle = keyword.trim().toLowerCase();
  if (!needle) return text;
  const index = text.toLowerCase().indexOf(needle);
  if (index < 0) return text;
  return (
    <>
      {text.slice(0, index)}
      <mark className="xl-history__mark">
        {text.slice(index, index + needle.length)}
      </mark>
      {text.slice(index + needle.length)}
    </>
  );
}

/** 历史会话抽屉：覆盖在消息区上，搜索 / 切换 / 重命名 / 置顶 / 删除 */
export function SessionHistoryDrawer() {
  const sessions = useChatStore((state) => state.sessions);
  const messages = useChatStore((state) => state.messages);
  const activeSessionId = useChatStore((state) => state.activeSessionId);
  const loading = useChatStore((state) => state.loading);
  const historyQuery = useChatStore((state) => state.historyQuery);
  const setHistoryQuery = useChatStore((state) => state.setHistoryQuery);
  const setHistoryOpen = useChatStore((state) => state.setHistoryOpen);
  const selectSession = useChatStore((state) => state.selectSession);
  const newSession = useChatStore((state) => state.newSession);
  const renameSession = useChatStore((state) => state.renameSession);
  const deleteSession = useChatStore((state) => state.deleteSession);
  const togglePin = useChatStore((state) => state.togglePin);
  const requestConfirm = useUiStore((state) => state.requestConfirm);

  const [query, setQuery] = useState("");
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const [menu, setMenu] = useState<MenuState | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);

  /*
   * 抽屉 portal 到 body 并用 fixed 定位盖住 AI 面板的消息区：
   * 面板 `.xl-ai` 自己带 backdrop-filter，会形成 backdrop root，
   * 停留在面板内部的子元素再做 backdrop-filter 时模糊不到面板背后的界面
   * （看上去只有半透明色、没有毛玻璃）。搬到 body 后与其他浮层一样采样整个页面背景。
   * 逐帧对齐 `.xl-ai__body` 的矩形，拖拽分界线 / 窗口缩放时同步跟随。
   */
  useLayoutEffect(() => {
    let raf = 0;
    let alive = true;
    const sync = () => {
      if (!alive) return;
      const layer = layerRef.current;
      const body = document.querySelector<HTMLElement>(".xl-ai__body");
      if (layer && body) {
        const rect = body.getBoundingClientRect();
        layer.style.top = `${Math.round(rect.top)}px`;
        layer.style.left = `${Math.round(rect.left)}px`;
        layer.style.width = `${Math.round(rect.width)}px`;
        layer.style.height = `${Math.round(rect.height)}px`;
      }
      raf = window.requestAnimationFrame(sync);
    };
    sync();
    return () => {
      alive = false;
      window.cancelAnimationFrame(raf);
    };
  }, []);

  const close = () => setHistoryOpen(false);

  useEffect(() => {
    setHistoryQuery("");
    searchRef.current?.focus();
  }, [setHistoryQuery]);

  // 输入防抖 200ms，命中标题与首条消息
  useEffect(() => {
    const timer = window.setTimeout(() => setHistoryQuery(query), 200);
    return () => window.clearTimeout(timer);
  }, [query, setHistoryQuery]);

  const filtered = useMemo(() => {
    const keyword = historyQuery.trim().toLowerCase();
    return [...sessions]
      /*
       * 先剔掉「不该出现在列表里的会话」：草稿（后端没有记录）与 0 条消息的空会话。
       * 列表的语义是「数据库里真正存下来的会话」，不是"前端当前开着的标签"。
       */
      .filter((session) => isListedSession(session))
      .filter((session) => {
        if (!keyword) return true;
        const first = messages[session.id]?.[0]?.content ?? "";
        return (
          session.title.toLowerCase().includes(keyword) ||
          first.toLowerCase().includes(keyword)
        );
      })
      .sort((a, b) => {
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });
  }, [sessions, messages, historyQuery]);

  const startRename = (session: ChatSession) => {
    setRenamingId(session.id);
    setRenameValue(session.title);
  };

  const commitRename = () => {
    if (renamingId) renameSession(renamingId, renameValue);
    setRenamingId(null);
  };

  const menuEntries: MenuEntry[] = menu
    ? [
      {
        type: "item",
        id: "rename",
        label: "重命名",
        icon: "edit",
        onSelect: () => startRename(menu.session),
      },
      {
        type: "item",
        id: "pin",
        label: menu.session.pinned ? "取消置顶" : "置顶会话",
        icon: "pin",
        onSelect: () => togglePin(menu.session.id),
      },
      { type: "separator", id: "sep" },
      {
        type: "item",
        id: "delete",
        label: "删除会话",
        icon: "trash",
        danger: true,
        onSelect: () =>
          requestConfirm({
            title: "删除会话",
            message: `「${menu.session.title}」及其消息将被删除，此操作不可撤销。`,
            confirmLabel: "删除",
            tone: "danger",
            onConfirm: () => deleteSession(menu.session.id),
          }),
      },
    ]
    : [];

  return createPortal(
    <div ref={layerRef} className="xl-history-layer">
      {/* 遮罩只做鼠标点击关闭：不让全屏透明按钮进入 Tab 顺序（键盘用 Esc 或抽屉内关闭键） */}
      <div className="xl-history__scrim" aria-hidden onClick={close} />

      <section
        className="xl-history"
        aria-label="历史会话"
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.stopPropagation();
            if (menu) setMenu(null);
            else if (renamingId) setRenamingId(null);
            else close();
          }
        }}
      >
        <header className="xl-history__header">
          <span className="xl-history__heading">历史会话</span>
          <IconButton icon="close" label="关闭历史会话" onClick={close} />
        </header>

        <div className="xl-history__search">
          <Input
            ref={searchRef}
            icon="search"
            placeholder="搜索标题或首条消息"
            aria-label="搜索历史会话"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            suffix={
              query ? (
                <button
                  type="button"
                  className="xl-history__clear"
                  aria-label="清空搜索"
                  onClick={() => setQuery("")}
                >
                  <Icon name="close" aria-hidden />
                </button>
              ) : (
                <kbd className="xl-kbd">Esc</kbd>
              )
            }
          />
        </div>

        <div className="xl-history__list xl-scroll">
          {loading && filtered.length === 0 && (
            <div className="xl-history__skeleton">
              {[0, 1, 2, 3].map((index) => (
                <div className="xl-history__skeleton-row" key={index}>
                  <Skeleton width="64%" height={10} />
                  <Skeleton width="42%" height={9} />
                </div>
              ))}
            </div>
          )}

          {!loading && filtered.length === 0 && (
            <div className="xl-history__empty">
              <Icon name="comment-discussion" aria-hidden />
              <p>
                {historyQuery
                  ? "没有匹配的会话"
                  : "暂无历史会话"}
              </p>
            </div>
          )}

          <ul className="xl-history__items">
            {filtered.map((session) => (
              <li
                key={session.id}
                className={cn(
                  "xl-history__item",
                  session.id === activeSessionId && "is-active",
                )}
              >
                {renamingId === session.id ? (
                  <div className="xl-history__main xl-history__main--editing">
                    <input
                      autoFocus
                      className="xl-history__rename"
                      aria-label="会话标题"
                      value={renameValue}
                      onChange={(event) => setRenameValue(event.target.value)}
                      onBlur={commitRename}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          commitRename();
                        } else if (event.key === "Escape") {
                          event.preventDefault();
                          event.stopPropagation();
                          setRenamingId(null);
                        }
                      }}
                    />
                  </div>
                ) : (
                  <button
                    type="button"
                    className="xl-history__main"
                    title={session.title}
                    onClick={() => void selectSession(session.id)}
                    onDoubleClick={() => startRename(session)}
                  >
                    <span className="xl-history__title">
                      {session.pinned && (
                        <Icon name="pin" className="xl-history__pin"
                          aria-label="已置顶" />
                      )}
                      <span className="xl-ellipsis">
                        {highlight(session.title, historyQuery)}
                      </span>
                    </span>
                    <span className="xl-history__meta">
                      <span>{formatRelativeTime(session.updatedAt)}</span>
                      <span className="xl-history__dot" aria-hidden />
                      <span>{session.messageCount} 条消息</span>
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  className="xl-history__more"
                  aria-label={`更多操作：${session.title}`}
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    setMenu({
                      x: rect.right - 8,
                      y: rect.bottom + 4,
                      anchor: event.currentTarget,
                      session,
                    });
                  }}
                >
                  <Icon name="ellipsis" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        </div>

        <footer className="xl-history__footer">
          <Button variant="primary" icon="add" block onClick={newSession}>
            新建会话
          </Button>
        </footer>
      </section>

      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          anchor={menu.anchor}
          entries={menuEntries}
          ariaLabel="会话操作"
          onClose={() => setMenu(null)}
        />
      )}
    </div>,
    document.body,
  );
}
