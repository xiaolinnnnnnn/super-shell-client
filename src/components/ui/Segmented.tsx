import { useId, useRef, type KeyboardEvent } from "react";
import { motion } from "framer-motion";
import { cn } from "../../utils/cn";
import { SPRING_SNAPPY } from "../../utils/motion";
import { Icon } from "./Icon";

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  /** 语义图标名（见 Icon.tsx） */
  icon?: string;
  disabled?: boolean;
}

interface SegmentedProps<T extends string = string> {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
}

/**
 * 分段控件（Apple Segmented Control）。
 *
 * <p>胶囊底 + 滑块用 framer-motion `layoutId` 在选中项之间平滑过渡；
 * 键盘左右方向键切换（roving tabindex，与原生 radio 组一致）。
 * `reducedMotion="user"` 时滑块直接落位，不做位移动画。
 */
export function Segmented<T extends string = string>({
  value,
  options,
  onChange,
  ariaLabel,
  size = "md",
  className,
}: SegmentedProps<T>) {
  const pillId = useId();
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const move = (from: number, step: number) => {
    const count = options.length;
    for (let offset = 1; offset <= count; offset += 1) {
      const index = (from + step * offset + count * count) % count;
      const option = options[index];
      if (option && !option.disabled) {
        onChange(option.value);
        itemRefs.current[index]?.focus();
        return;
      }
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const current = options.findIndex((option) => option.value === value);
    if (current < 0) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      move(current, 1);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      move(current, -1);
    }
  };

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={cn("xl-segmented", `xl-segmented--${size}`, className)}
      onKeyDown={onKeyDown}
    >
      {options.map((option, index) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            ref={(element) => {
              itemRefs.current[index] = element;
            }}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            disabled={option.disabled}
            className={cn("xl-segmented__item", selected && "is-selected")}
            onClick={() => {
              if (!selected) onChange(option.value);
            }}
          >
            {selected && (
              <motion.span
                layoutId={pillId}
                className="xl-segmented__pill"
                transition={SPRING_SNAPPY}
                aria-hidden
              />
            )}
            {option.icon && <Icon name={option.icon} className="xl-segmented__icon" />}
            <span className="xl-segmented__label">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}
