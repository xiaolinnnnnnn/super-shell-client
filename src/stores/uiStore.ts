import { create } from "zustand";
import { persist } from "zustand/middleware";
import { dualPersistStorage } from "../utils/dualCache";
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_SETTINGS,
  normalizeSettings,
  type AppSettings,
} from "../types/settings";
import { AUX_MIN_WIDTH, SIDEBAR_MIN_WIDTH } from "../utils/workbenchLayout";

export type ThemeName = "dark-modern" | "light-modern";
export type ActivityId = "servers" | "commands" | "ai";
/* 连接表单不再占据侧栏（“server-form” 视图已废弃），改为居中对话框 */
export type OverlayKind = "none" | "command" | "settings" | "server-form";

/* 三区尺寸常量对齐 VS Code：
 * - 侧栏 sidebarPart.ts `minimumWidth = 170`、`getInitialSize` 取 `Math.max(width, 300)`；
 * - 辅助栏 auxiliaryBarPart.ts `minimumWidth = 170`、`preferredWidth = 300`；
 * 最小宽度只保留一份定义（utils/workbenchLayout.ts），此处直接引用，
 * 避免挤压算法与 store 校验各写一个字面量而漂移。
 * 上限不再是固定值，而是“窗口宽 - 邻居最小尺寸”的动态值。 */
export const SIDEBAR_MIN = SIDEBAR_MIN_WIDTH;
export const SIDEBAR_DEFAULT = 300;
export const AUX_MIN = AUX_MIN_WIDTH;
export const AUX_DEFAULT = 300;

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  onConfirm: () => void;
}

interface UiState {
  theme: ThemeName;
  activity: ActivityId;
  sidebarVisible: boolean;
  sidebarWidth: number;
  auxVisible: boolean;
  auxWidth: number;
  overlay: OverlayKind;
  confirm: ConfirmRequest | null;
  settings: AppSettings;

  setTheme: (theme: ThemeName) => void;
  toggleTheme: () => void;
  setActivity: (activity: ActivityId) => void;
  toggleSidebar: () => void;
  setSidebarVisible: (visible: boolean) => void;
  setSidebarWidth: (width: number) => void;
  toggleAux: () => void;
  setAuxVisible: (visible: boolean) => void;
  setAuxWidth: (width: number) => void;
  openOverlay: (overlay: Exclude<OverlayKind, "none">) => void;
  closeOverlay: () => void;
  requestConfirm: (request: ConfirmRequest) => void;
  resolveConfirm: (confirmed: boolean) => void;
  updateSettings: (patch: Partial<AppSettings>) => void;
}

export const useUiStore = create<UiState>()(
  persist(
    (set, get) => ({
      theme: "dark-modern",
      activity: "servers",
      sidebarVisible: true,
      sidebarWidth: SIDEBAR_DEFAULT,
      auxVisible: true,
      auxWidth: AUX_DEFAULT,
      overlay: "none",
      confirm: null,
      settings: DEFAULT_SETTINGS,

      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set({
          theme:
            get().theme === "dark-modern" ? "light-modern" : "dark-modern",
        }),
      setActivity: (activity) => set({ activity }),

      toggleSidebar: () => set({ sidebarVisible: !get().sidebarVisible }),
      setSidebarVisible: (sidebarVisible) => set({ sidebarVisible }),
      setSidebarWidth: (width) =>
        set({ sidebarWidth: Math.max(Math.round(width), SIDEBAR_MIN) }),

      toggleAux: () => set({ auxVisible: !get().auxVisible }),
      setAuxVisible: (auxVisible) => set({ auxVisible }),
      setAuxWidth: (width) =>
        set({ auxWidth: Math.max(Math.round(width), AUX_MIN) }),

      openOverlay: (overlay) => set({ overlay }),
      closeOverlay: () => set({ overlay: "none" }),

      requestConfirm: (confirm) => set({ confirm }),
      resolveConfirm: (confirmed) => {
        const request = get().confirm;
        set({ confirm: null });
        if (confirmed) request?.onConfirm();
      },

      updateSettings: (patch) =>
        set({
          settings: normalizeSettings({ ...get().settings, ...patch }),
        }),
    }),
    {
      name: "xl.ui.v1",
      storage: dualPersistStorage as never,
      /* v2：设置从"三个字段"扩展为完整领域模型；旧值在 migrate 里收敛，
       * 不会因为新增字段缺失而把 localStorage 里的偏好丢掉。 */
      version: 4,
      migrate: (persisted, version) => {
        const state = persisted as Partial<UiState> | undefined;
        if (!state) return persisted as UiState;
        if (version < 2) {
          state.settings = normalizeSettings(state.settings);
          if (state.activity === ("files" as ActivityId)) {
            state.activity = "commands";
          }
        }
        /* v3：默认数据源切到 Java 后端。老用户 localStorage 里留着的 "mock"
         * 只在这次迁移里翻一次，之后仍然尊重用户在设置里的选择。 */
        if (version < 3) {
          state.settings = normalizeSettings({
            ...state.settings,
            apiMode: "http",
          });
        }
        /* v4：服务端地址从本地 8091 切换到线上 term.xiaolin.help */
        if (version < 4) {
          state.settings = normalizeSettings({
            ...state.settings,
            apiBaseUrl: DEFAULT_API_BASE_URL,
          });
        }
        return state as UiState;
      },
      partialize: (state) => ({
        theme: state.theme,
        activity: state.activity,
        sidebarVisible: state.sidebarVisible,
        sidebarWidth: state.sidebarWidth,
        auxVisible: state.auxVisible,
        auxWidth: state.auxWidth,
        settings: state.settings,
      }),
      onRehydrateStorage: () => (state) => {
        if (!state) return;
        state.sidebarWidth = Math.max(state.sidebarWidth, SIDEBAR_MIN);
        state.auxWidth = Math.max(state.auxWidth, AUX_MIN);
        state.settings = normalizeSettings(state.settings);
        if (state.activity !== "servers" && state.activity !== "commands") {
          state.activity = "ai";
        }
      },
    },
  ),
);
