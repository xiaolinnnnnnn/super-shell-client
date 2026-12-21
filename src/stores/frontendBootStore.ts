import { create } from "zustand";
import { hydrateDualCache } from "../utils/dualCache";
import { useApprovalStore } from "./approvalStore";
import { useAuthStore } from "./authStore";
import { restoreChatDraft } from "./chatStore";
import { useQuickCommandStore } from "./quickCommandStore";
import { useUiStore } from "./uiStore";

export interface FrontendBootStatus {
  /** 前端本地缓存与状态恢复是否完成 */
  ready: boolean;
  /** 前端初始化阶段进度（0~18），后端阶段从 18 之后接续 */
  progress: number;
  message: string;
}

interface FrontendBootState extends FrontendBootStatus {
  setStatus: (patch: Partial<FrontendBootStatus>) => void;
}

export const useFrontendBootStore = create<FrontendBootState>((set) => ({
  ready: false,
  progress: 2,
  message: "正在初始化前端…",
  setStatus: (patch) => set(patch),
}));

let bootPromise: Promise<void> | null = null;

/**
 * 前端初始化：双级缓存对齐、持久化 store 水合、权限规则落盘、恢复草稿。
 * 桌面端在启动页渲染后异步执行，让启动页能真实展示“正在初始化前端”阶段。
 */
export function startFrontendBoot(): Promise<void> {
  if (bootPromise) return bootPromise;

  bootPromise = (async () => {
    const { setStatus } = useFrontendBootStore.getState();
    try {
      setStatus({ progress: 6, message: "正在初始化前端…" });
      await hydrateDualCache();
      setStatus({ progress: 11, message: "正在恢复本地配置…" });
      await Promise.all([
        useUiStore.persist.rehydrate(),
        useAuthStore.persist.rehydrate(),
        useQuickCommandStore.persist.rehydrate(),
        useApprovalStore.persist.rehydrate(),
      ]);
      setStatus({ progress: 15, message: "正在恢复本地配置…" });
      /* 权限模式与规则即使仍是默认值也落一份，保证两侧始终有完整快照 */
      const approval = useApprovalStore.getState();
      approval.setRules(approval.rules.map((rule) => ({ ...rule })));
      restoreChatDraft();
      setStatus({ progress: 18, message: "正在初始化前端…" });
    } catch {
      /* 双级缓存不可用时退回当前 localStorage / 默认值，保证应用可启动 */
    } finally {
      setStatus({ ready: true, progress: 18, message: "正在加载本地服务…" });
    }
  })();

  return bootPromise;
}
