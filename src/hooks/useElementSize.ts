import { useCallback, useEffect, useRef, useState } from "react";

/**
 * 观测元素的内容盒尺寸（ResizeObserver）。
 *
 * 用 callback ref 而不是 `useRef` + `useLayoutEffect(..., [])`：调用方可能在
 * 空态与真实内容之间切换根节点（例如工作区），`useRef` 版本只会在首次挂载时
 * 绑定一次，换了 DOM 节点后永远测不到尺寸（宽度恒为 0，网格不渲染）。
 */
export function useElementSize<T extends HTMLElement>() {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const observerRef = useRef<ResizeObserver | null>(null);

  const ref = useCallback((element: T | null) => {
    observerRef.current?.disconnect();
    observerRef.current = null;
    if (!element) return;

    const measure = () => {
      const rect = element.getBoundingClientRect();
      setSize((prev) =>
        Math.abs(prev.width - rect.width) < 0.5 &&
          Math.abs(prev.height - rect.height) < 0.5
          ? prev
          : { width: rect.width, height: rect.height },
      );
    };

    // 同步测一次，避免首帧按 0 尺寸布局闪一下
    measure();

    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observerRef.current = observer;
  }, []);

  useEffect(() => () => observerRef.current?.disconnect(), []);

  return { ref, ...size };
}
