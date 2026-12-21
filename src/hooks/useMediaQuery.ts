import { useEffect, useState } from "react";

/**
 * 订阅一个 CSS 媒体查询。
 *
 * <p>用于按视口切换浮层形态（例如桌面 Dialog → 窄屏底部 Sheet）。
 * 非浏览器环境（vitest / SSR）一律返回 false，不影响逻辑单测。
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    /* Safari < 14 只有 addListener；两套都做兼容 */
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    }
    mql.addListener(onChange);
    return () => mql.removeListener(onChange);
  }, [query]);

  return matches;
}
