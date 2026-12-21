import { create } from "zustand";
import type { ConnectionProbe } from "../types/api";
import type {
  ServerDraft,
  ServerDraftErrors,
  ServerProfile,
  ServerRuntime,
} from "../types/server";
import { SERVER_COLORS } from "../types/server";
import { api } from "../services/api";
import { hasErrors, validateServerDraft } from "../utils/validate";
import { toast } from "./toastStore";
import { userFacingMessage } from "../utils/userMessage";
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
  privateKeyContent: "",
  privateKeyFileName: "",
  passphrase: "",
  hasStoredPassword: false,
  hasStoredKey: false,
  group: "未分组",
  color: SERVER_COLORS[3],
  note: "",
  connectTimeout: "15",
  keepaliveInterval: "10",
  startupCommand: "",
  compression: true,
  strictHostKeyCheck: false,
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
  /* 私钥内容只在本次填写里有效：后端从不回传，编辑时靠 privateKeyPath 回显 */
  privateKeyContent: "",
  privateKeyFileName: "",
  passphrase: server.passphrase ?? "",
  hasStoredPassword: server.hasPassword ?? Boolean(server.password),
  hasStoredKey: server.hasPrivateKey ?? false,
  group: server.group,
  color: server.color,
  note: server.note ?? "",
  connectTimeout: String(server.connectTimeout ?? 15),
  keepaliveInterval: String(server.keepaliveInterval ?? 10),
  startupCommand: server.startupCommand ?? "",
  compression: server.compression ?? true,
  strictHostKeyCheck: server.strictHostKeyCheck ?? false,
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

  load: (options?: { silent?: boolean }) => Promise<boolean>;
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

  load: async (options) => {
    const silent = options?.silent === true;
    if (!silent) set({ loading: true, loadError: null });
    try {
      const servers = await api.listServers();
      /* 数据未变化时不写回：周期热更新不能每轮都刷新服务器列表 */
      const current = get();
      const shouldSet =
        !silent ||
        current.loading ||
        current.loadError !== null ||
        JSON.stringify(current.servers) !== JSON.stringify(servers);
      if (shouldSet) {
        set({ servers, loading: false, loadError: null });
      }
      return true;
    } catch (error) {
      const message = userFacingMessage(
        error instanceof Error ? error.message : "",
        "服务器列表加载失败，请检查服务状态后重试",
      );
      if (silent) {
        /* 静默刷新失败保留已有列表；首次加载尚无数据时仍把失败原因展示出来 */
        if (get().servers.length === 0) set({ loadError: message });
        return false;
      }
      set({ loading: false, loadError: message });
      return false;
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

  /* 关闭表单即丢弃草稿，避免上传/输入的私钥内容、密码与口令残留在内存中 */
  cancelForm: () => set({ draft: emptyDraft(), draftErrors: {}, probe: null }),

  updateDraft: (patch) => {
    const previous = get().draftErrors;
    const draft = { ...get().draft, ...patch };
    /* 影响校验结果的联动字段（上传私钥内容 / 切换认证方式等）变化后，
     * 必须重新检查旧错误是否仍然成立，否则保存按钮会被残留错误一直禁用 */
    const fresh = validateServerDraft(draft);
    const errors: ServerDraftErrors = {};
    (Object.keys(previous) as Array<keyof ServerDraft>).forEach((key) => {
      if (Object.prototype.hasOwnProperty.call(patch, key)) return;
      if (fresh[key]) errors[key] = previous[key];
    });
    set({ draft, draftErrors: errors });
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
      privateKeyContent:
        draft.authType === "privateKey" ? draft.privateKeyContent : undefined,
      passphrase:
        draft.authType === "privateKey" ? draft.passphrase : undefined,
      group: draft.group,
      color: draft.color,
      note: draft.note.trim() || undefined,
      connectTimeout: Number(draft.connectTimeout) || 15,
      keepaliveInterval: Number(draft.keepaliveInterval) || 0,
      startupCommand: draft.startupCommand.trim(),
      compression: draft.compression,
      strictHostKeyCheck: draft.strictHostKeyCheck,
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
        /* 保存成功后立即清空草稿里的私钥内容与密码明文 */
        draft: emptyDraft(),
        draftErrors: {},
      });
      useUiStore.getState().closeOverlay();
      toast.success(existing ? "连接已更新" : "连接已创建", `${saved.name} · ${saved.username}@${saved.host}`);
      return true;
    } catch (error) {
      set({ saving: false });
      toast.error(
        "保存失败",
        userFacingMessage(
          error instanceof Error ? error.message : "",
          "请检查填写内容或稍后重试",
        ),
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
        userFacingMessage(error instanceof Error ? error.message : "", "请稍后重试"),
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
    /*
     * 测试连接必须把认证信息一起送过去。
     * 以前这里只挑了 host/port/username，password 与私钥全部丢掉，
     * 后端收到的是「没有凭据的探活」，于是密码和密钥两种方式都测不通。
     */
    const probe = await api.testConnection({
      id: draft.id ?? "",
      name: draft.name,
      host: draft.host.trim(),
      port: Number(draft.port),
      username: draft.username.trim(),
      authType: draft.authType,
      password: draft.authType === "password" ? draft.password : undefined,
      privateKeyPath: draft.authType === "privateKey" ? draft.privateKeyPath.trim() : undefined,
      privateKeyContent: draft.authType === "privateKey" ? draft.privateKeyContent : undefined,
      passphrase: draft.authType === "privateKey" ? draft.passphrase : undefined,
      group: draft.group,
      color: draft.color,
      connectTimeout: Number(draft.connectTimeout) || 15,
      keepaliveInterval: Number(draft.keepaliveInterval) || 0,
      startupCommand: draft.startupCommand.trim(),
      compression: draft.compression,
      strictHostKeyCheck: draft.strictHostKeyCheck,
      createdAt: "",
      updatedAt: "",
    });
    set({ testing: false, probe });
  },

  setRuntime: (id, runtime) =>
    set({ runtimes: { ...get().runtimes, [id]: runtime } }),
}));
