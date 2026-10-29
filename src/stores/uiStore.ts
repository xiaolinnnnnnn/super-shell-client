import { create } from "zustand";
import { persist } from "zustand/middleware";
import { clamp } from "../utils/format";

export type ThemeName = "dark-modern" | "light-modern";
export type ActivityId = "servers" | "files" | "ai";
/* 连接表单不再占据侧栏（“server-form” 视图已废弃），改为居中对话框 */
export type OverlayKind = "none" | "command" | "settings" | "server-form";

export const SIDEBAR_MIN = 180;
export const SIDEBAR_MAX = 500;
export const SIDEBAR_DEFAULT = 260;
export const AUX_MIN = 340;
export const AUX_MAX = 720;
export const AUX_DEFAULT = 400;

export interface AppSettings {
  terminalFontSize: number;
  terminalFontFamily: string;
  autoReconnect: boolean;
}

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
      settings: {
        terminalFontSize: 13,
        terminalFontFamily: "Cascadia Mono",
        autoReconnect: true,
      },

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
        set({ sidebarWidth: clamp(width, SIDEBAR_MIN, SIDEBAR_MAX) }),

      toggleAux: () => set({ auxVisible: !get().auxVisible }),
      setAuxVisible: (auxVisible) => set({ auxVisible }),
      setAuxWidth: (width) =>
        set({ auxWidth: clamp(width, AUX_MIN, AUX_MAX) }),

      openOverlay: (overlay) => set({ overlay }),
      closeOverlay: () => set({ overlay: "none" }),

      requestConfirm: (confirm) => set({ confirm }),
      resolveConfirm: (confirmed) => {
        const request = get().confirm;
        set({ confirm: null });
        if (confirmed) request?.onConfirm();
      },

      updateSettings: (patch) =>
        set({ settings: { ...get().settings, ...patch } }),
    }),
    {
      name: "xl.ui.v1",
      version: 1,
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
        state.sidebarWidth = clamp(
          state.sidebarWidth,
          SIDEBAR_MIN,
          SIDEBAR_MAX,
        );
        state.auxWidth = clamp(state.auxWidth, AUX_MIN, AUX_MAX);
      },
    },
  ),
);
