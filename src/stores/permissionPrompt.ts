import { create } from "zustand";

/** 开启「完全访问」前的风险确认：Promise 化的全局弹窗状态 */
interface PermissionPromptState {
  open: boolean;
  resolve: ((confirmed: boolean) => void) | null;
  request: () => Promise<boolean>;
  settle: (confirmed: boolean) => void;
}

export const usePermissionPrompt = create<PermissionPromptState>((set, get) => ({
  open: false,
  resolve: null,

  request: () => {
    /* 防御性收口：若上一次确认还没结束（理论上不会），先按取消处理，避免 Promise 悬挂 */
    get().resolve?.(false);
    return new Promise<boolean>((resolve) => {
      set({ open: true, resolve });
    });
  },

  settle: (confirmed) => {
    const pending = get().resolve;
    set({ open: false, resolve: null });
    pending?.(confirmed);
  },
}));

/** 统一入口：任何把权限模式切到「完全访问」的操作都必须先经过它 */
export function confirmFullAccess(): Promise<boolean> {
  return usePermissionPrompt.getState().request();
}
