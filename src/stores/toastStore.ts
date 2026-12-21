import { create } from "zustand";

export type ToastTone = "info" | "success" | "warning" | "error";

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  description?: string;
  /** 可选操作按钮（如「撤销」），执行后自动关闭通知 */
  action?: ToastAction;
  /** 渐隐中标记：先挂 .is-leaving 播完过渡，LEAVE_MS 后才从列表卸载 */
  leaving?: boolean;
}

/** 与 overlay.css 中 .xl-toast 的退出过渡时长保持一致 */
const LEAVE_MS = 200;

/** 普通通知停留 4.2s；错误通知需要更长的阅读时间，停留 6s */
const TTL_DEFAULT = 4200;
const TTL_ERROR = 6000;

/** 同时最多展示（未退场）3 条，避免极端情况下堆叠遮挡输入区 */
const MAX_VISIBLE = 3;

interface ToastState {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, "id" | "leaving">, ttl?: number) => string;
  dismiss: (id: string) => void;
}

/** 每条通知的自动过期计时器：去重刷新与手动关闭时都要清掉旧计时 */
const timers = new Map<string, ReturnType<typeof setTimeout>>();

function scheduleDismiss(
  id: string,
  ttl: number,
  dismiss: (id: string) => void,
): void {
  const previous = timers.get(id);
  if (previous !== undefined) clearTimeout(previous);
  timers.set(
    id,
    setTimeout(() => {
      timers.delete(id);
      dismiss(id);
    }, ttl),
  );
}

function defaultTtl(tone: ToastTone): number {
  return tone === "error" ? TTL_ERROR : TTL_DEFAULT;
}

export const useToastStore = create<ToastState>((set, get) => {
  const dismiss = (id: string) => {
    const target = get().toasts.find((toast) => toast.id === id);
    // 重复 dismiss（自动过期 + 手动关闭）只生效一次
    if (!target || target.leaving) return;
    const timer = timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      timers.delete(id);
    }
    set({
      toasts: get().toasts.map((toast) =>
        toast.id === id ? { ...toast, leaving: true } : toast,
      ),
    });
    setTimeout(() => {
      set({ toasts: get().toasts.filter((toast) => toast.id !== id) });
    }, LEAVE_MS);
  };

  return {
    toasts: [],

    push: (input, ttl) => {
      const { toasts } = get();

      /* 同一标题 + 描述（且不带操作按钮）：合并为同一条并重置计时，
       * 避免连续触发同类事件时堆叠刷屏 */
      const duplicate = !input.action
        ? toasts.find(
            (toast) =>
              !toast.leaving &&
              !toast.action &&
              toast.title === input.title &&
              toast.description === input.description,
          )
        : undefined;
      if (duplicate) {
        set({
          toasts: toasts.map((toast) =>
            toast.id === duplicate.id ? { ...toast, ...input } : toast,
          ),
        });
        scheduleDismiss(duplicate.id, ttl ?? defaultTtl(input.tone), dismiss);
        return duplicate.id;
      }

      /* 超出上限：先让最早一条未退场的通知开始退场 */
      const active = toasts.filter((toast) => !toast.leaving);
      if (active.length >= MAX_VISIBLE) dismiss(active[0].id);

      const id = `toast-${crypto.randomUUID()}`;
      set({ toasts: [...get().toasts, { ...input, id }] });
      scheduleDismiss(id, ttl ?? defaultTtl(input.tone), dismiss);
      return id;
    },

    dismiss,
  };
});

export const toast = {
  info: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "info", title, description, action }),
  success: (title: string, description?: string, action?: ToastAction) =>
    useToastStore
      .getState()
      .push({ tone: "success", title, description, action }),
  warning: (title: string, description?: string, action?: ToastAction) =>
    useToastStore
      .getState()
      .push({ tone: "warning", title, description, action }),
  error: (title: string, description?: string, action?: ToastAction) =>
    useToastStore
      .getState()
      .push({ tone: "error", title, description, action }),
};
