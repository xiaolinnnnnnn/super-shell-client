import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cn } from "../../utils/cn";
import { mountFloating } from "./placement";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  icon?: string;
  disabled?: boolean;
}

interface SelectProps {
  value: string;
  options: SelectOption[];
  onChange: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  size?: "sm" | "md";
  align?: "left" | "right";
  menuWidth?: number;
  loading?: boolean;
  className?: string;
  /** 仅显示图标与当前值，用于输入框工具条 */
  compact?: boolean;
  renderValue?: (option: SelectOption | undefined) => ReactNode;
}

export function Select({
  value,
  options,
  onChange,
  ariaLabel,
  placeholder = "请选择",
  size = "md",
  align = "left",
  menuWidth,
  loading = false,
  className,
  compact = false,
  renderValue,
}: SelectProps) {
  const listId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = options.find((option) => option.value === value);

  const openPopup = () => {
    setActiveIndex(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        popupRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  /* 弹层定位交给 mountFloating：同帧直接写 popup.style，滚动/缩放实时跟随、零漂移；
   * 触发按钮被卸载则自动收起。 */
  useLayoutEffect(() => {
    if (!open) return undefined;
    const popup = popupRef.current;
    if (!popup) return undefined;
    const handle = mountFloating(popup, {
      getAnchorRect: () => {
        const el = triggerRef.current;
        return el && el.isConnected ? el.getBoundingClientRect() : null;
      },
      align: align === "right" ? "end" : "start",
      gap: 4,
      maxHeight: 320,
      getWidth: (anchorWidth) =>
        // 显式指定 menuWidth 时优先满足（如模型下拉需完整展示名称+“本地”徒章），
        // 不受紧凑态 200px 封顶限制；未指定时紧凑态仍封顶 200px 避免超宽面板。
        menuWidth
          ? Math.max(menuWidth, anchorWidth)
          : compact
            ? Math.min(200, Math.max(anchorWidth, 160))
            : Math.max(anchorWidth, 180),
      onAnchorGone: () => setOpen(false),
    });
    popup.focus();
    return () => handle.destroy();
  }, [open, align, compact, menuWidth]);

  const commit = (option: SelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    close();
  };

  const onPopupKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      let next = activeIndex;
      for (let i = 0; i < options.length; i += 1) {
        next = (next + step + options.length) % options.length;
        if (!options[next]?.disabled) break;
      }
      setActiveIndex(next);
      return;
    }
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      const option = options[activeIndex];
      if (option) commit(option);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={cn(
          "xl-select",
          `xl-select--${size}`,
          compact && "xl-select--compact",
          open && "is-open",
          className,
        )}
        onClick={() => (open ? close() : openPopup())}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" && !open) {
            event.preventDefault();
            openPopup();
          }
        }}
      >
        {loading ? (
          <span className="xl-select__label">加载中…</span>
        ) : (
          (renderValue?.(selected) ?? (
            <>
              {selected?.icon && (
                <i
                  className={cn("codicon", `codicon-${selected.icon}`)}
                  aria-hidden
                />
              )}
              <span className="xl-select__label xl-ellipsis">
                {selected?.label ?? placeholder}
              </span>
              {selected?.badge && (
                <span className="xl-badge">{selected.badge}</span>
              )}
            </>
          ))
        )}
        <i className="codicon codicon-chevron-down xl-select__chevron" aria-hidden />
      </button>

      {open &&
        createPortal(
          <div
            ref={popupRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            tabIndex={-1}
            className={cn(
              "xl-select__popup",
              compact && "xl-select__popup--compact",
            )}
            onKeyDown={onPopupKeyDown}
          >
            {options.length === 0 && (
              <div className="xl-select__empty">没有可选项</div>
            )}
            {options.map((option, index) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={option.value === value}
                disabled={option.disabled}
                className={cn(
                  "xl-select__option",
                  index === activeIndex && "is-active",
                  option.value === value && "is-selected",
                )}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => commit(option)}
              >
                {option.icon && (
                  <i
                    className={cn("codicon", `codicon-${option.icon}`)}
                    aria-hidden
                  />
                )}
                <span className="xl-select__text">
                  <span className="xl-select__option-label">
                    <span className="xl-select__option-name">{option.label}</span>
                    {option.badge && (
                      <span className="xl-badge">{option.badge}</span>
                    )}
                  </span>
                  {option.description && (
                    <span className="xl-select__option-desc">
                      {option.description}
                    </span>
                  )}
                </span>
                {option.value === value && (
                  <i className="codicon codicon-check" aria-hidden />
                )}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
