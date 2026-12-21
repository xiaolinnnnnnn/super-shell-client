import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { cn } from "../../utils/cn";
import { SPRING_DEFAULT } from "../../utils/motion";
import { mountFloating } from "./placement";
import { Icon } from "./Icon";

export interface SelectOption {
  value: string;
  label: string;
  description?: string;
  badge?: string;
  /** 语义图标名（见 Icon.tsx），或直接给一个 SVG 节点 */
  icon?: string | ReactNode;
  disabled?: boolean;
}

/**
 * 选项图标：字符串走 Icon 组件，节点原样渲染。
 *
 * <p>字符串形式需保证 Icon.tsx 的映射表里有对应图形，否则会落到兜底图形。
 */
function OptionIcon({ icon }: { icon: string | ReactNode }) {
  if (typeof icon === "string") {
    return <Icon name={icon} />;
  }
  return (
    <span className="xl-select__icon" aria-hidden>
      {icon}
    </span>
  );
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
  /**
   * 弹层宽度只贴合内容（fit-content）。
   *
   * <p>工具行的紧凑选择器默认走这个模式：弹层不再按按钮宽度撑成固定 248/264px，
   * 而是刚好包住最长那条文字，再留 `--xl-select-fit-pad` 的呼吸量，
   * 超出上限才省略——既不会横向过大，也不会出现大片空白显得"悬空"。
   */
  fitContent?: boolean;
  /** 弹层与触发按钮的垂直间距（px），默认 6 */
  menuGap?: number;
  /**
   * 弹层垂直方向偏好，默认 auto。
   * 传 "top" 时只要上方放得下就固定朝上，适合同组选择器方向保持一致。
   */
  menuPlacement?: "auto" | "top";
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
  fitContent = false,
  menuGap = 6,
  menuPlacement = "auto",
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
      gap: menuGap,
      maxHeight: 320,
      placement: menuPlacement,
      /* fitContent：不写死宽度，交给弹层自身的 fit-content 量出来，
       * mountFloating 会退化成用 popup.offsetWidth 做视口钳制。 */
      getWidth: fitContent
        ? undefined
        : (anchorWidth) =>
            menuWidth
              ? Math.max(menuWidth, anchorWidth)
              : compact
                ? Math.min(200, Math.max(anchorWidth, 160))
                : Math.max(anchorWidth, 180),
      onAnchorGone: () => setOpen(false),
    });
    popup.focus();
    return () => handle.destroy();
  }, [open, align, compact, menuWidth, fitContent, menuGap, menuPlacement]);

  /* 键盘高亮项跟随滚入视野（VS Code List.reveal） */
  useEffect(() => {
    if (!open) return;
    popupRef.current
      ?.querySelector<HTMLElement>(`[data-index="${activeIndex}"]`)
      ?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  const commit = (option: SelectOption) => {
    if (option.disabled) return;
    onChange(option.value);
    close();
  };

  /* 一屏可见行数：VS Code SelectBox 用 List 的可见高度换页（focusNextPage） */
  const pageStep = () => {
    const popup = popupRef.current;
    const row = popup?.querySelector<HTMLElement>(".xl-select__option");
    if (!popup || !row || row.offsetHeight === 0) return 5;
    return Math.max(1, Math.floor(popup.clientHeight / row.offsetHeight));
  };

  /** 从 target 起按方向找第一个可用项：VS Code 会跳过连续 disabled */
  const nearestEnabled = (target: number, step: number) => {
    for (let i = target; i >= 0 && i < options.length; i += step) {
      if (!options[i]?.disabled) return i;
    }
    return -1;
  };

  const focusOption = (index: number) => {
    if (index >= 0) setActiveIndex(index);
  };

  /*
   * 键位完全照 selectBoxCustom.ts：Enter/Tab 提交（#79339）、Esc 关闭、
   * ↑↓ 不环绕、PageUp/PageDown 按屏换页、Home/End 到首个/末个可用项、
   * 可打印字符做首字符导航（模拟原生 select 的 type-ahead）。
   */
  const onPopupKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      event.preventDefault();
      /* 弹层在 body 上：不拦下会继续冒泡到宿主对话框的 Esc 监听，连带关掉对话框 */
      event.stopPropagation();
      close();
      return;
    }
    if (event.key === "Enter" || event.key === "Tab") {
      event.preventDefault();
      event.stopPropagation();
      const option = options[activeIndex];
      if (option) commit(option);
      return;
    }
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusOption(nearestEnabled(activeIndex + 1, 1));
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      focusOption(nearestEnabled(activeIndex - 1, -1));
      return;
    }
    if (event.key === "PageDown") {
      event.preventDefault();
      focusOption(
        nearestEnabled(
          Math.min(options.length - 1, activeIndex + pageStep()),
          1,
        ),
      );
      return;
    }
    if (event.key === "PageUp") {
      event.preventDefault();
      focusOption(
        nearestEnabled(Math.max(0, activeIndex - pageStep()), -1),
      );
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      focusOption(nearestEnabled(0, 1));
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      focusOption(nearestEnabled(options.length - 1, -1));
      return;
    }
    if (
      event.key.length === 1 &&
      !event.ctrlKey &&
      !event.metaKey &&
      !event.altKey
    ) {
      const char = event.key.toUpperCase();
      for (let offset = 1; offset < options.length; offset += 1) {
        const index = (activeIndex + offset) % options.length;
        if (
          !options[index]?.disabled &&
          options[index].label.charAt(0).toUpperCase() === char
        ) {
          event.preventDefault();
          setActiveIndex(index);
          return;
        }
      }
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
              {selected?.icon && <OptionIcon icon={selected.icon} />}
              <span className="xl-select__label xl-ellipsis">
                {selected?.label ?? placeholder}
              </span>
              {selected?.badge && (
                <span className="xl-badge">{selected.badge}</span>
              )}
            </>
          ))
        )}
        <Icon name="chevron-down" className="xl-select__chevron" />
      </button>

      {open &&
        createPortal(
          <motion.div
            ref={popupRef}
            id={listId}
            role="listbox"
            aria-label={ariaLabel}
            tabIndex={-1}
            className={cn(
              "xl-select__popup",
              compact && "xl-select__popup--compact",
              fitContent && "xl-select__popup--fit",
            )}
            initial={{
              opacity: 0,
              scale: 0.97,
              y: menuPlacement === "top" ? 4 : -4,
            }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={SPRING_DEFAULT}
            style={{
              /* 向上弹出时从底边生长、自下而上展开，避免"从顶部缩着往上跳" */
              transformOrigin: `${menuPlacement === "top" ? "bottom" : "top"} ${
                align === "right" ? "right" : "left"
              }`,
            }}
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
                data-index={index}
                disabled={option.disabled}
                className={cn(
                  "xl-select__option",
                  index === activeIndex && "is-active",
                  option.value === value && "is-selected",
                )}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => commit(option)}
              >
                {option.icon && <OptionIcon icon={option.icon} />}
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
                  <Icon name="check" className="xl-select__check" />
                )}
              </button>
            ))}
          </motion.div>,
          document.body,
        )}
    </>
  );
}
