/**
 * 浮层（下拉 / 菜单）定位原语。
 *
 * 设计目标（对齐 VS Code / floating-ui 的标准行为）：
 * 1. 始终锚定在触发按钮下方（gap 4px）；下方空间不足且上方更宽裕时翻到上方。
 * 2. 弹层随任意滚动容器（含内部列表、消息流）与窗口缩放实时跟随，且**同帧写回 style**，
 *    不经过 React state / rAF 节流，从根本上消除「弹层比按钮慢半拍」的漂移。
 * 3. 翻转时用弹层**实测高度**（而非预留的 maxHeight）反推 top，
 *    保证弹层底边精确贴住按钮上方，绝不出现大段偏移。
 *
 * 弹层一律 portal 到 body 并 fixed 定位，由本模块直接写 left / top / width / maxHeight。
 */

/** 与视口边缘保持的最小间距 */
export const FLOATING_MARGIN = 8;

export interface FloatingOptions {
  /** 返回触发按钮当前在视口中的矩形；返回 null 表示按钮已被卸载 */
  getAnchorRect: () => DOMRect | null;
  /** 水平对齐：start=左边缘对齐按钮左侧，end=右边缘对齐按钮右侧，center=居中 */
  align?: "start" | "end" | "center";
  /** 与按钮的垂直间距，默认 4 */
  gap?: number;
  /** 弹层最大高度硬上限，默认 320 */
  maxHeight?: number;
  /** 计算弹层宽度（入参为按钮宽度）；不提供则沿用弹层自身的自然宽度（CSS min/max-width） */
  getWidth?: (anchorWidth: number) => number;
  /** 按钮被卸载时的回调（通常关闭弹层） */
  onAnchorGone?: () => void;
}

export interface FloatingHandle {
  /** 立即重算一次（内容变化导致高度变化时调用） */
  refresh: () => void;
  destroy: () => void;
}

export function mountFloating(
  popup: HTMLElement,
  options: FloatingOptions,
): FloatingHandle {
  const {
    getAnchorRect,
    align = "start",
    gap = 4,
    maxHeight = 320,
    getWidth,
    onAnchorGone,
  } = options;

  const update = () => {
    const rect = getAnchorRect();
    if (!rect) {
      onAnchorGone?.();
      return;
    }
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    /* 水平：按 align 定位后再钳进视口。未提供 getWidth 时用弹层自然宽度（CSS min/max-width） */
    popup.style.width = "";
    const width = getWidth ? getWidth(rect.width) : popup.offsetWidth;
    let left =
      align === "end"
        ? rect.right - width
        : align === "center"
          ? rect.left + rect.width / 2 - width / 2
          : rect.left;
    left = Math.max(FLOATING_MARGIN, Math.min(left, vw - width - FLOATING_MARGIN));

    /* 垂直：先按硬上限量一次内容自然高度，再决定朝向与最终高度 */
    popup.style.maxHeight = `${maxHeight}px`;
    const natural = popup.scrollHeight;
    const cap = Math.min(natural, maxHeight);
    const spaceBelow = vh - rect.bottom - gap - FLOATING_MARGIN;
    const spaceAbove = rect.top - gap - FLOATING_MARGIN;

    const fitsBelow = spaceBelow >= cap;
    const fitsAbove = spaceAbove >= cap;
    const flip = !fitsBelow && (fitsAbove || spaceAbove > spaceBelow);
    const avail = flip ? spaceAbove : spaceBelow;
    const finalHeight = Math.max(80, Math.min(cap, avail));
    /* 用实测高度反推 top，翻转时弹层底边精确贴按钮上方 gap */
    const top = flip ? rect.top - gap - finalHeight : rect.bottom + gap;

    popup.style.width = `${Math.round(width)}px`;
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
    popup.style.maxHeight = `${Math.round(finalHeight)}px`;
    popup.classList.toggle("is-flipped", flip);
  };

  /* 仅当触发按钮矩形或视口发生变化时才重算并写回，避免逐帧空写导致的布局抖动 */
  let lastSig = "";
  const reposition = () => {
    const rect = getAnchorRect();
    if (!rect) {
      onAnchorGone?.();
      return;
    }
    const sig = `${Math.round(rect.left)}|${Math.round(rect.top)}|${Math.round(
      rect.width,
    )}|${Math.round(rect.height)}|${window.innerWidth}|${window.innerHeight}`;
    if (sig === lastSig) return;
    lastSig = sig;
    update();
  };

  reposition();

  const listenerOpts: AddEventListenerOptions = { capture: true, passive: true };
  /* scroll 不冒泡，但 window 上的捕获监听能收到任意内部容器的滚动；
   * 这里同步重算（非 rAF），保证弹层与按钮同帧移动、零漂移。 */
  window.addEventListener("scroll", reposition, listenerOpts);
  window.addEventListener("resize", reposition, listenerOpts);

  /* 逐帧跟随：弹层打开后，触发按钮可能因「对话框入场动画 / 焦点自动滚入视野 /
   * 周边布局回流」而继续位移——这些都不触发 scroll/resize，只靠事件监听会漏跟，
   * 表现为弹层与按钮错位漂移。用 rAF 每帧比对锚点矩形，位移即同帧写回，彻底消除漂移。 */
  let raf = 0;
  let alive = true;
  const loop = () => {
    if (!alive) return;
    reposition();
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);

  return {
    refresh: () => {
      lastSig = "";
      reposition();
    },
    destroy: () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.removeEventListener("scroll", reposition, listenerOpts);
      window.removeEventListener("resize", reposition, listenerOpts);
    },
  };
}
