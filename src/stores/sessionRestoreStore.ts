import { create } from "zustand";

interface SessionRestoreState {
  /** 是否正在校验本地登录态 */
  active: boolean;
  /** 恢复登录态阶段进度（0~100，BootScreen 会映射到整体进度条尾段） */
  progress: number;
  message: string;
  begin: () => void;
  update: (progress: number, message: string) => void;
  finish: (message: string) => void;
}

/**
 * 登录态恢复进度：桌面端内置后端就绪后，校验本地 token / 拉取用户资料期间使用。
 * 阶段文字会随等待时长变化，配合进度条高光动画避免用户误以为启动卡死。
 */
export const useSessionRestoreStore = create<SessionRestoreState>((set) => ({
  active: false,
  progress: 0,
  message: "",
  begin: () =>
    set({ active: true, progress: 4, message: "正在读取本地登录状态…" }),
  update: (progress, message) =>
    set({
      progress: Math.min(99, Math.max(0, Math.round(progress))),
      message,
    }),
  finish: (message) =>
    set({ active: false, progress: 100, message }),
}));
