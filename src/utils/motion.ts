import type { Transition } from "framer-motion";

/**
 * 弹簧与橡皮筋参数。
 *
 * <p>与 apple-design / HIG 的默认值对齐：response 0.35、damping 0.85；
 * 动效一律只动 transform / opacity，且必须可被用户再次触摸或 reduced-motion 中断。
 */

/** 常用默认弹簧（面板、浮层、按压回弹） */
export const SPRING_DEFAULT: Transition = {
  type: "spring",
  stiffness: 420,
  damping: 32,
  mass: 0.9,
};

/** Sheet / 大面板收放：稍软一些，避免「弹过头」 */
export const SPRING_SOFT: Transition = {
  type: "spring",
  stiffness: 340,
  damping: 34,
  mass: 1,
};

/** 快速微交互（开关、选中态） */
export const SPRING_SNAPPY: Transition = {
  type: "spring",
  stiffness: 520,
  damping: 36,
  mass: 0.7,
};

/** 标准缓动曲线（秒制，与 CSS `--xl-ease` 同源） */
export const EASE_STANDARD: [number, number, number, number] = [0.2, 0.8, 0.2, 1];

/** 浮层 / 遮罩的入场时长（与 `--xl-dur-fast` 对应） */
export const DURATION_ENTER = 0.2;

/** 通知退场时长（比入场略短，退场不拖泥带水） */
export const DURATION_LEAVE = 0.18;

/** 底部抽屉遮罩淡入时长 */
export const DURATION_SHEET = 0.22;

/**
 * 橡皮筋阻力公式：
 *
 *   resistance(d, limit) = limit * (1 - 1 / (d / limit * c + 1))
 *
 * <p>输出恒小于输入（阻尼），d 越大越接近 limit；c 越大阻力越明显，默认 0.55。
 * 用于自定义滚动 / 抽屉越界拖拽：跟手 1:1，越界部分走阻尼，松手走弹簧回弹。
 *
 * @param distance 越界距离（px，取正值）
 * @param limit    容器维度（px），例如抽屉高度
 * @param c        阻尼系数，默认 0.55
 */
export function rubberBand(distance: number, limit: number, c = 0.55): number {
  if (distance <= 0 || limit <= 0) return 0;
  const d = distance;
  return limit * (1 - 1 / ((d / limit) * c + 1));
}

/**
 * 是否应降级动效（prefers-reduced-motion）。
 *
 * <p>非浏览器环境（vitest / SSR）返回 false，避免测试环境报错。
 */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
