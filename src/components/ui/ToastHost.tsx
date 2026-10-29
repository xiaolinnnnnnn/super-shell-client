import { useToastStore, type ToastTone } from "../../stores/toastStore";

const ICONS: Record<ToastTone, string> = {
  info: "codicon-info",
  success: "codicon-pass",
  warning: "codicon-warning",
  error: "codicon-error",
};

export function ToastHost() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div className="xl-toast-host" role="region" aria-label="通知">
      {toasts.map((item) => (
        <div
          key={item.id}
          role="status"
          aria-live="polite"
          className={[
            "xl-toast",
            `xl-toast--${item.tone}`,
            item.leaving ? "is-leaving" : "",
          ].join(" ")}
        >
          <i className={`codicon ${ICONS[item.tone]}`} aria-hidden />
          <div className="xl-toast__body">
            <div className="xl-toast__title">{item.title}</div>
            {item.description && <div>{item.description}</div>}
            {item.action && (
              <button
                type="button"
                className="xl-toast__action"
                onClick={() => {
                  item.action?.run();
                  dismiss(item.id);
                }}
              >
                {item.action.label}
              </button>
            )}
          </div>
          <button
            type="button"
            className="xl-iconbtn xl-iconbtn--16 xl-toast__close"
            aria-label="关闭通知"
            onClick={() => dismiss(item.id)}
          >
            <i className="codicon codicon-close" aria-hidden />
          </button>
        </div>
      ))}
    </div>
  );
}
