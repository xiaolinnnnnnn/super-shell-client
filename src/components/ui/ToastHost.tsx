import { motion } from "framer-motion";
import { useToastStore, type ToastTone } from "../../stores/toastStore";
import { DURATION_LEAVE, EASE_STANDARD, SPRING_DEFAULT } from "../../utils/motion";
import { Icon } from "./Icon";

const ICONS: Record<ToastTone, string> = {
  info: "info",
  success: "pass",
  warning: "warning",
  error: "error",
};

export function ToastHost() {
  const toasts = useToastStore((state) => state.toasts);
  const dismiss = useToastStore((state) => state.dismiss);

  if (toasts.length === 0) return null;

  return (
    <div className="xl-toast-host" role="region" aria-label="通知">
      {toasts.map((item) => (
        <motion.div
          key={item.id}
          layout
          role="status"
          aria-live="polite"
          className={[
            "xl-toast",
            `xl-toast--${item.tone}`,
            item.leaving ? "is-leaving" : "",
          ].join(" ")}
          initial={{ opacity: 0, y: 12, scale: 0.96 }}
          animate={
            item.leaving
              ? {
                  opacity: 0,
                  y: 8,
                  scale: 0.98,
                  transition: { duration: DURATION_LEAVE, ease: EASE_STANDARD },
                }
              : { opacity: 1, y: 0, scale: 1, transition: SPRING_DEFAULT }
          }
        >
          <Icon name={ICONS[item.tone]} />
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
            <Icon name="close" />
          </button>
        </motion.div>
      ))}
    </div>
  );
}
