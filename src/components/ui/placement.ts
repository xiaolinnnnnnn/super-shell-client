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
  /**
   * 垂直方向偏好：
   * - auto（默认）：下方放得下就朝下，放不下才翻到上方；
   * - top：只要上方放得下就固定朝上（上方不够时才退回下方）。
   *   用于 Composer 工具行这类贴近窗口底部的选择器，保证同组下拉方向一致。
   */
  placement?: "auto" | "top";
  /** 计算弹层宽度（入参为按钮宽度）；不提供则沿用弹层自身的自然宽度（CSS min/max-width） */
  getWidth?: (anchorWidth: number) => number;
  /** 按钮被卸载时的回调（通常关闭弹层） */
  onAnchorGone?: () => void;
}

/**
 * 垂直翻转判定（纯函数，便于单测）：
 * 返回 true 表示弹层应落在锚点上方。
 */
export function resolveFlip(
  placement: "auto" | "top",
  spaceBelow: number,
  spaceAbove: number,
  wanted: number,
): boolean {
  if (placement === "top") {
    return spaceAbove >= wanted || spaceAbove > spaceBelow;
  }
  return spaceBelow < wanted && (spaceAbove >= wanted || spaceAbove > spaceBelow);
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
    placement = "auto",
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

    /* 垂直：先按硬上限量一次内容自然高度，再决定朝向 */
    popup.style.maxHeight = `${maxHeight}px`;
    const natural = popup.scrollHeight;
    const wanted = Math.min(natural, maxHeight);
    const spaceBelow = vh - rect.bottom - gap - FLOATING_MARGIN;
    const spaceAbove = rect.top - gap - FLOATING_MARGIN;
    const flip = resolveFlip(placement, spaceBelow, spaceAbove, wanted);
    const avail = Math.max(0, flip ? spaceAbove : spaceBelow);
    /* 两侧都很挤时给一个下限，宁可轻微超出视口也不要缩成一条缝 */
    const limited = Math.min(wanted, Math.max(avail, Math.min(wanted, 96)));
    popup.style.maxHeight = `${Math.round(limited)}px`;

    /*
     * 关键：用**实际渲染高度**反推 top。
     * 以前用「预算高度」反推，菜单项很少时（比如只有 2 项、高度 44px）
     * 预算却按 80px 起算，弹层就会被顶到离按钮几十像素的空中。
     * maxHeight 只封顶不撑高，所以这里必须量一次真实高度。
     */
    const height = popup.getBoundingClientRect().height;
    const top = flip ? rect.top - gap - height : rect.bottom + gap;

    popup.style.width = `${Math.round(width)}px`;
    popup.style.left = `${Math.round(left)}px`;
    popup.style.top = `${Math.round(top)}px`;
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

  /*
   * 弹层自身尺寸变化（字体晚到、图标加载、选项过滤后变短）不会改变锚点矩形，
   * 旧实现因此会保留一次「按旧高度算出来的 top」，表现为弹层离按钮越来越远。
   * 这里监听弹层尺寸，一变就重新贴边。
   */
  let resizing = false;
  const observer =
    typeof ResizeObserver === "undefined"
      ? null
      : new ResizeObserver(() => {
          if (resizing) return;
          resizing = true;
          try {
            lastSig = "";
            update();
          } finally {
            resizing = false;
          }
        });
  observer?.observe(popup);

  /* 首帧内容可能还没排版完（字体、图标），下一帧再对齐一次 */
  const settle = requestAnimationFrame(() => {
    if (!alive) return;
    lastSig = "";
    update();
  });

  return {
    refresh: () => {
      lastSig = "";
      reposition();
    },
    destroy: () => {
      alive = false;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(settle);
      observer?.disconnect();
      window.removeEventListener("scroll", reposition, listenerOpts);
      window.removeEventListener("resize", reposition, listenerOpts);
    },
  };
}
