import { create } from "zustand";
import type { ConnectionProbe } from "../types/api";
import type {
  ServerDraft,
  ServerDraftErrors,
  ServerProfile,
  ServerRuntime,
} from "../types/server";
import { SERVER_COLORS } from "../types/server";
import { api } from "../utils/api";
import { hasErrors, validateServerDraft } from "../utils/validate";
import { toast } from "./toastStore";
import { useUiStore } from "./uiStore";

export const emptyDraft = (): ServerDraft => ({
  id: null,
  name: "",
  host: "",
  port: "22",
  username: "root",
  authType: "password",
  password: "",
  privateKeyPath: "",
  passphrase: "",
  group: "未分组",
  color: SERVER_COLORS[3],
  note: "",
});

const toDraft = (server: ServerProfile): ServerDraft => ({
  id: server.id,
  name: server.name,
  host: server.host,
  port: String(server.port),
  username: server.username,
  authType: server.authType,
  password: server.password ?? "",
  privateKeyPath: server.privateKeyPath ?? "",
  passphrase: server.passphrase ?? "",
  group: server.group,
  color: server.color,
  note: server.note ?? "",
});

interface ServerState {
  servers: ServerProfile[];
  loading: boolean;
  loadError: string | null;
  search: string;
  selection: string | null;
  runtimes: Record<string, ServerRuntime>;
  collapsedGroups: string[];
  draft: ServerDraft;
  draftErrors: ServerDraftErrors;
  saving: boolean;
  testing: boolean;
  probe: ConnectionProbe | null;

  load: () => Promise<void>;
  setSearch: (search: string) => void;
  select: (id: string | null) => void;
  toggleGroup: (group: string) => void;
  startCreate: () => void;
  startEdit: (id: string) => void;
  cancelForm: () => void;
  updateDraft: (patch: Partial<ServerDraft>) => void;
  validate: () => boolean;
  save: () => Promise<boolean>;
  remove: (id: string) => Promise<void>;
  test: () => Promise<void>;
  setRuntime: (id: string, runtime: ServerRuntime) => void;
}

export const useServerStore = create<ServerState>((set, get) => ({
  servers: [],
  loading: false,
  loadError: null,
  search: "",
  selection: null,
  runtimes: {},
  collapsedGroups: [],
  draft: emptyDraft(),
  draftErrors: {},
  saving: false,
  testing: false,
  probe: null,

  load: async () => {
    set({ loading: true, loadError: null });
    try {
      const servers = await api.listServers();
      set({ servers, loading: false });
    } catch (error) {
      set({
        loading: false,
        loadError: error instanceof Error ? error.message : "加载服务器失败",
      });
    }
  },

  setSearch: (search) => set({ search }),
  select: (selection) => set({ selection }),

  toggleGroup: (group) => {
    const collapsed = get().collapsedGroups;
    set({
      collapsedGroups: collapsed.includes(group)
        ? collapsed.filter((item) => item !== group)
        : [...collapsed, group],
    });
  },

  startCreate: () => {
    set({ draft: emptyDraft(), draftErrors: {}, probe: null });
    /* 新建连接：与设置一样弹出居中对话框（不再占据左侧栏） */
    useUiStore.getState().openOverlay("server-form");
  },

  startEdit: (id) => {
    const server = get().servers.find((item) => item.id === id);
    if (!server) return;
    set({ draft: toDraft(server), draftErrors: {}, probe: null });
    useUiStore.getState().openOverlay("server-form");
  },

  cancelForm: () => set({ draftErrors: {}, probe: null }),

  updateDraft: (patch) => {
    const errors = { ...get().draftErrors };
    (Object.keys(patch) as Array<keyof ServerDraft>).forEach((key) => {
      delete errors[key];
    });
    set({ draft: { ...get().draft, ...patch }, draftErrors: errors });
  },

  validate: () => {
    const errors = validateServerDraft(get().draft);
    set({ draftErrors: errors });
    return !hasErrors(errors);
  },

  save: async () => {
    if (!get().validate()) return false;
    const draft = get().draft;
    const existing = get().servers.find((item) => item.id === draft.id);
    const now = new Date().toISOString();
    const profile: ServerProfile = {
      id: draft.id ?? crypto.randomUUID(),
      name: draft.name.trim(),
      host: draft.host.trim(),
      port: Number(draft.port),
      username: draft.username.trim(),
      authType: draft.authType,
      password: draft.authType === "password" ? draft.password : undefined,
      privateKeyPath:
        draft.authType === "privateKey" ? draft.privateKeyPath.trim() : undefined,
      passphrase:
        draft.authType === "privateKey" ? draft.passphrase : undefined,
      group: draft.group,
      color: draft.color,
      note: draft.note.trim() || undefined,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    };

    set({ saving: true });
    try {
      const saved = await api.saveServer(profile);
      const servers = existing
        ? get().servers.map((item) => (item.id === saved.id ? saved : item))
        : [...get().servers, saved];
      set({
        servers,
        saving: false,
        selection: saved.id,
        probe: null,
      });
      useUiStore.getState().closeOverlay();
      toast.success(existing ? "连接已更新" : "连接已创建", `${saved.name} · ${saved.username}@${saved.host}`);
      return true;
    } catch (error) {
      set({ saving: false });
      toast.error(
        "保存失败",
        error instanceof Error ? error.message : "请稍后重试",
      );
      return false;
    }
  },

  remove: async (id) => {
    const server = get().servers.find((item) => item.id === id);
    try {
      await api.deleteServer(id);
      set({
        servers: get().servers.filter((item) => item.id !== id),
        selection: get().selection === id ? null : get().selection,
      });
      toast.success("连接已删除", server?.name);
    } catch (error) {
      toast.error(
        "删除失败",
        error instanceof Error ? error.message : "请稍后重试",
      );
    }
  },

  test: async () => {
    const draft = get().draft;
    const errors = validateServerDraft(draft);
    const blocking: ServerDraftErrors = {};
    if (errors.host) blocking.host = errors.host;
    if (errors.username) blocking.username = errors.username;
    if (errors.port) blocking.port = errors.port;
    if (hasErrors(blocking)) {
      set({ draftErrors: { ...get().draftErrors, ...blocking }, probe: null });
      return;
    }

    set({ testing: true, probe: null });
    const probe = await api.testConnection({
      id: draft.id ?? "",
      name: draft.name,
      host: draft.host.trim(),
      port: Number(draft.port),
      username: draft.username.trim(),
      authType: draft.authType,
      group: draft.group,
      color: draft.color,
      createdAt: "",
      updatedAt: "",
    });
    set({ testing: false, probe });
  },

  setRuntime: (id, runtime) =>
    set({ runtimes: { ...get().runtimes, [id]: runtime } }),
}));

export const selectServerStatus = (id: string) => (state: ServerState) =>
  state.runtimes[id]?.status ?? "idle";
