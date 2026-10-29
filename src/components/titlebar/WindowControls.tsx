import { useEffect, useState } from "react";
import { cn } from "../../utils/cn";
import { windowApi } from "../../utils/tauriWindow";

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
        className="xl-window-controls__btn"
        aria-label="最小化"
        title="最小化"
        onClick={() => windowApi?.minimize()}
      >
        <i className="codicon codicon-chrome-minimize" aria-hidden />
      </button>
      <button
        type="button"
        className="xl-window-controls__btn"
        aria-label={maximized ? "还原" : "最大化"}
        title={maximized ? "还原" : "最大化"}
        onClick={() => windowApi?.toggleMaximize()}
      >
        <i
          className={cn(
            "codicon",
            maximized ? "codicon-chrome-restore" : "codicon-chrome-maximize",
          )}
          aria-hidden
        />
      </button>
      <button
        type="button"
        className="xl-window-controls__btn xl-window-controls__btn--close"
        aria-label="关闭"
        title="关闭"
        onClick={() => windowApi?.close()}
      >
        <i className="codicon codicon-chrome-close" aria-hidden />
      </button>
    </div>
  );
}
