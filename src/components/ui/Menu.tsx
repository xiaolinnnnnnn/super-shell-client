import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { cn } from "../../utils/cn";
import { SPRING_DEFAULT } from "../../utils/motion";
import { mountFloating, FLOATING_MARGIN } from "./placement";
import { Icon } from "./Icon";

export interface MenuAction {
  type: "item";
  id: string;
  label: string;
  /** 语义图标名（见 Icon.tsx），或直接给一个 SVG 节点 */
  icon?: string | ReactNode;
  shortcut?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect: () => void;
}

export interface MenuSeparator {
  type: "separator";
  id: string;
}

export type MenuEntry = MenuAction | MenuSeparator;

interface MenuProps {
  /** 没有 anchor 时使用（右键菜单落在指针位置等） */
  x: number;
  y: number;
  /**
   * 下拉按钮元素。传入后菜单始终锚定在该元素下方，
   * 页面 / 列表滚动时一起跟随，不会停在旧坐标上。
   */
  anchor?: HTMLElement | null;
  entries: MenuEntry[];
  onClose: () => void;
  ariaLabel?: string;
}

export function Menu({ x, y, anchor, entries, onClose, ariaLabel }: MenuProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(-1);

  useLayoutEffect(() => {
    ref.current?.focus();
  }, []);

  /* 下拉按钮锁定：命令式同帧跟随，滚动/缩放零漂移；按钮卸载则收起 */
  useLayoutEffect(() => {
    if (!anchor) return undefined;
    const popup = ref.current;
    if (!popup) return undefined;
    const handle = mountFloating(popup, {
      getAnchorRect: () =>
        anchor.isConnected ? anchor.getBoundingClientRect() : null,
      align: "start",
      gap: 4,
      maxHeight: 320,
      onAnchorGone: onClose,
    });
    return () => handle.destroy();
  }, [anchor, onClose]);

  /* 指针右键菜单：按打开坐标定位一次；页面滚动/窗口缩放会使其脱离来源，直接收起 */
  useLayoutEffect(() => {
    if (anchor) return undefined;
    const popup = ref.current;
    if (!popup) return undefined;
    const box = popup.getBoundingClientRect();
    const left = Math.max(
      FLOATING_MARGIN,
      Math.min(x, window.innerWidth - box.width - FLOATING_MARGIN),
    );
    const top = Math.max(
      FLOATING_MARGIN,
      Math.min(y, window.innerHeight - box.height - FLOATING_MARGIN),
    );
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
    const close = () => onClose();
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [anchor, x, y, onClose]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) onClose();
    };
    const onBlur = () => onClose();
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("blur", onBlur);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [onClose]);

  const actionable = entries
    .map((entry, index) => ({ entry, index }))
    .filter(
      (item): item is { entry: MenuAction; index: number } =>
        item.entry.type === "item" && !item.entry.disabled,
    );

  const move = (step: number) => {
    if (actionable.length === 0) return;
    const current = actionable.findIndex((item) => item.index === activeIndex);
    const next =
      (current + step + actionable.length) % actionable.length;
    setActiveIndex(actionable[next].index);
  };

  return createPortal(
    <motion.div
      ref={ref}
      role="menu"
      aria-label={ariaLabel}
      tabIndex={-1}
      className="xl-menu"
      initial={{ opacity: 0, scale: 0.96, y: -4 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={SPRING_DEFAULT}
      style={{ transformOrigin: "top left" }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          move(1);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          move(-1);
        } else if (event.key === "Enter") {
          const entry = entries[activeIndex];
          if (entry?.type === "item" && !entry.disabled) {
            event.preventDefault();
            onClose();
            entry.onSelect();
          }
        }
      }}
    >
      {entries.map((entry, index) =>
        entry.type === "separator" ? (
          <div key={entry.id} className="xl-menu__separator" role="separator" />
        ) : (
          <button
            key={entry.id}
            type="button"
            role="menuitem"
            disabled={entry.disabled}
            className={cn(
              "xl-menu__item",
              entry.danger && "is-danger",
              index === activeIndex && "is-active",
            )}
            onMouseEnter={() => setActiveIndex(index)}
            onClick={() => {
              onClose();
              entry.onSelect();
            }}
          >
            {entry.icon ? (
              typeof entry.icon === "string" ? (
                <Icon name={entry.icon} />
              ) : (
                <span className="xl-menu__icon" aria-hidden>
                  {entry.icon}
                </span>
              )
            ) : (
              <span className="xl-menu__icon-space" />
            )}
            <span className="xl-menu__label">{entry.label}</span>
            {entry.shortcut && (
              <kbd className="xl-kbd xl-menu__shortcut">{entry.shortcut}</kbd>
            )}
          </button>
        ),
      )}
    </motion.div>,
    document.body,
  );
}
