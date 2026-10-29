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

/** 与 overlay.css 中 .xl-toast 的 transition 时长保持一致 */
const LEAVE_MS = 200;

interface ToastState {
  toasts: ToastItem[];
  push: (toast: Omit<ToastItem, "id" | "leaving">, ttl?: number) => string;
  dismiss: (id: string) => void;
}

export const useToastStore = create<ToastState>((set, get) => ({
  toasts: [],

  push: (toast, ttl = 4200) => {
    const id = `toast-${crypto.randomUUID()}`;
    set({ toasts: [...get().toasts, { ...toast, id }] });
    window.setTimeout(() => get().dismiss(id), ttl);
    return id;
  },

  dismiss: (id) => {
    const target = get().toasts.find((toast) => toast.id === id);
    // 重复 dismiss（自动过期 + 手动关闭）只生效一次
    if (!target || target.leaving) return;
    set({
      toasts: get().toasts.map((toast) =>
        toast.id === id ? { ...toast, leaving: true } : toast,
      ),
    });
    window.setTimeout(() => {
      set({ toasts: get().toasts.filter((toast) => toast.id !== id) });
    }, LEAVE_MS);
  },
}));

export const toast = {
  info: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "info", title, description, action }),
  success: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "success", title, description, action }),
  warning: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "warning", title, description, action }),
  error: (title: string, description?: string, action?: ToastAction) =>
    useToastStore.getState().push({ tone: "error", title, description, action }),
};
