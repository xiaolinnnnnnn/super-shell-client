import { useEffect, useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

/** 短横线自身高度（与 CSS .xl-tab-indicator 一致） */
const INDICATOR_HEIGHT = 2;
/** 距激活标签胶囊底边的内嵌距离：留 2px 下边距，不贴边 */
const INDICATOR_INSET_BOTTOM = 2;

interface TabIndicatorProps {
  /** 标签滚动列表：指示器作为其子元素渲染，随内容一起横向滚动 */
  listRef: RefObject<HTMLDivElement | null>;
  /** 触发重新测量的语义键（活动标签 + 标签顺序），布局变化由 ResizeObserver 兜底 */
  watch: string;
}

/**
 * 标签栏的当前位置短横线（24×2 胶囊，固定宽度）。
 * 位置由激活标签的实时矩形算出：水平居中于标签，垂直落在标签胶囊内部、
 * 距标签底边 2px（紧贴文字行盒下方），因此短横线是激活胶囊的一部分。
 * 放在滚动列表内部、以内容坐标写入 `transform`，因此：
 * - 切换标签只做纯横向位移，由 CSS transition 缓动，中途打断会从当前位置继续；
 * - 列表横向滚动时指示器跟随内容，无需额外监听 scroll；
 * - 首次挂载直接落位（无过渡），之后才启用位移动画。
 */
export function TabIndicator({ listRef, watch }: TabIndicatorProps) {
  const [position, setPosition] = useState<{ x: number; y: number } | null>(
    null,
  );
  const [animated, setAnimated] = useState(false);
  /* 子组件的 layout effect 先于父级宿主节点 ref 的挂载：首次渲染拿到 listRef 可能还是 null。
   * 挂载后用一次同步重渲染让测量 effect 重新执行，首帧即可落位。 */
  const [mounted, setMounted] = useState(false);

  useLayoutEffect(() => {
    setMounted(true);
  }, []);

  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;

    const measure = () => {
      const active = list.querySelector<HTMLElement>(
        '[role="tab"][aria-selected="true"]',
      );
      if (!active) {
        setPosition(null);
        return;
      }
      const listRect = list.getBoundingClientRect();
      const tabRect = active.getBoundingClientRect();
      const x =
        tabRect.left - listRect.left + list.scrollLeft + tabRect.width / 2;
      /* 指示器 top 落在激活标签底边上方 4px 处（2px 自身高度 + 2px 内嵌） */
      const y =
        tabRect.bottom -
        listRect.top +
        list.scrollTop -
        INDICATOR_HEIGHT -
        INDICATOR_INSET_BOTTOM;
      setPosition((prev) =>
        prev && prev.x === x && prev.y === y ? prev : { x, y },
      );
    };

    measure();

    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(measure);
      observer.observe(list);
      list
        .querySelectorAll<HTMLElement>('[role="tab"]')
        .forEach((tab) => observer?.observe(tab));
    }
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [listRef, watch, mounted]);

  /* 首帧落位之后再启用位移动画，避免首次挂载从 0 滑到当前标签 */
  useEffect(() => {
    if (position === null || animated) return;
    const frame = window.requestAnimationFrame(() => setAnimated(true));
    return () => window.cancelAnimationFrame(frame);
  }, [position, animated]);

  if (position === null) return null;

  return (
    <div
      aria-hidden
      className={
        animated ? "xl-tab-indicator is-animated" : "xl-tab-indicator"
      }
      style={{
        transform: `translate3d(${position.x}px, ${position.y}px, 0) translateX(-50%)`,
      }}
    />
  );
}
