import { useEffect, useState } from "react";
import { windowApi } from "../../utils/tauriWindow";
import { flushDualCache } from "../../utils/dualCache";

/**
 * macOS 交通灯窗口控制（左上角红 / 黄 / 绿）。
 *
 * <p>圆点本身只负责视觉，语义文字走 aria-label / title；
 * 拖拽、双击最大化仍由 TitleBar 的 onMouseDown 统一处理。
 */
export function WindowControls() {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    windowApi?.isMaximized().then(setMaximized).catch(() => undefined);
    windowApi
      ?.onResized(() => {
        windowApi?.isMaximized().then(setMaximized).catch(() => undefined);
      })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => undefined);
    return () => unlisten?.();
  }, []);

  return (
    <div className="xl-window-controls">
      <button
        type="button"
        className="xl-window-controls__btn xl-window-controls__btn--close"
        aria-label="关闭"
        title="关闭"
        onClick={() => {
          void flushDualCache().finally(() => windowApi?.close());
        }}
      >
        <span className="xl-window-controls__dot" aria-hidden />
      </button>
      <button
        type="button"
        className="xl-window-controls__btn xl-window-controls__btn--min"
        aria-label="最小化"
        title="最小化"
        onClick={() => windowApi?.minimize()}
      >
        <span className="xl-window-controls__dot" aria-hidden />
      </button>
      <button
        type="button"
        className="xl-window-controls__btn xl-window-controls__btn--max"
        aria-label={maximized ? "还原" : "最大化"}
        title={maximized ? "还原" : "最大化"}
        onClick={() => windowApi?.toggleMaximize()}
      >
        <span className="xl-window-controls__dot" aria-hidden />
      </button>
    </div>
  );
}
