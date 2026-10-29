import { create } from "zustand";
import type { AgentInfo, ModelInfo, PromptOptimizeResult } from "../types/ai";
import type { ChatMessage, ChatSession } from "../types/chat";
import { api } from "../utils/api";
import { useServerStore } from "./serverStore";
import { toast } from "./toastStore";

const subscriptions = new Map<string, () => void>();

/* ---------- 已开 tab 的本地持久化 ----------
 * 只存 id 列表与活动项：消息与会话本身以后端为准，重启时拿不到后会被洗掉，
 * 因此不会堆积“从未发言的空白 tab”。 */
const TABS_KEY = "xl.chat.tabs.v1";

interface TabSnapshot {
  openTabIds: string[];
  activeSessionId: string | null;
}

function readTabs(): TabSnapshot {
  try {
    const raw = localStorage.getItem(TABS_KEY);
    if (!raw) return { openTabIds: [], activeSessionId: null };
    const parsed = JSON.parse(raw) as Partial<TabSnapshot>;
    return {
      openTabIds: Array.isArray(parsed.openTabIds) ? parsed.openTabIds : [],
      activeSessionId:
        typeof parsed.activeSessionId === "string" ? parsed.activeSessionId : null,
    };
  } catch {
    return { openTabIds: [], activeSessionId: null };
  }
}

function writeTabs(snapshot: TabSnapshot) {
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify(snapshot));
  } catch {
    /* 存储满 / 隐私模式下写入失败不影响会话本身 */
  }
}

const nowIso = () => new Date().toISOString();

function patchMessage(
  list: ChatMessage[],
  id: string,
  patch: Partial<ChatMessage>,
): ChatMessage[] {
  return list.map((message) =>
    message.id === id ? { ...message, ...patch } : message,
  );
}

interface ChatState {
  models: ModelInfo[];
  agents: AgentInfo[];
  sessions: ChatSession[];
  /** 右侧面板已打开的会话（tab 顺序）：只表示“窗口”，关闭它不等于删除会话 */
  openTabIds: string[];
  activeSessionId: string | null;
  messages: Record<string, ChatMessage[]>;
  loading: boolean;
  streamingSessionId: string | null;
  draft: string;
  modelId: string;
  agentId: string;
  optimizing: boolean;
  optimized: PromptOptimizeResult | null;
  /** 优化前的原文，用于对比卡左侧展示 */
  optimizeSource: string;
  historyOpen: boolean;
  historyQuery: string;

  init: () => Promise<void>;
  selectSession: (sessionId: string) => Promise<void>;
  newSession: () => void;
  /** 在 tab 上切换：已开则激活，未开则新开一个 tab */
  openTab: (sessionId: string) => Promise<void>;
  /** 关闭 tab：仅移出 tab 列表，会话本身保留、无 toast；关掉最后一个则补一个空白对话 */
  closeTab: (sessionId: string) => void;
  renameSession: (sessionId: string, title: string) => void;
  deleteSession: (sessionId: string) => void;
  togglePin: (sessionId: string) => void;
  setDraft: (draft: string) => void;
  setModel: (modelId: string) => void;
  setAgent: (agentId: string) => void;
  send: (text: string) => Promise<void>;
  stop: () => Promise<void>;
  retry: (messageId: string) => Promise<void>;
  rollback: (messageId: string) => Promise<void>;
  optimize: () => Promise<void>;
  adoptOptimized: () => void;
  discardOptimized: () => void;
  clearOptimized: () => void;
  setHistoryOpen: (open: boolean) => void;
  setHistoryQuery: (query: string) => void;
  markAwaiting: (sessionId: string) => void;
}

export const useChatStore = create<ChatState>((set, get) => {
  const ensureSubscription = (sessionId: string) => {
    if (subscriptions.has(sessionId)) return;
    const unsubscribe = api.onMessageDelta(sessionId, (delta) => {
      const list = get().messages[sessionId];
      if (!list) return;
      const current = list.find((message) => message.id === delta.id);
      if (!current) return;

      const content = current.content + delta.delta;
      const status = delta.done
        ? current.status === "stopped"
          ? "stopped"
          : "done"
        : current.status === "queued" || current.status === "awaiting-approval"
          ? "streaming"
          : current.status;

      set({
        messages: {
          ...get().messages,
          [sessionId]: patchMessage(list, delta.id, { content, status }),
        },
      });
      if (delta.done && get().streamingSessionId === sessionId) {
        set({ streamingSessionId: null });
      }
    });
    subscriptions.set(sessionId, unsubscribe);
  };

  return {
    models: [],
    agents: [],
    sessions: [],
    openTabIds: [],
    activeSessionId: null,
    messages: {},
    loading: false,
    streamingSessionId: null,
    draft: "",
    modelId: "xl-1",
    agentId: "ops",
    optimizing: false,
    optimized: null,
    optimizeSource: "",
    historyOpen: false,
    historyQuery: "",

    init: async () => {
      if (get().models.length > 0) return;
      set({ loading: true });
      try {
        const [models, agents, sessions] = await Promise.all([
          api.listModels(),
          api.listAgents(),
          api.listSessions(),
        ]);
        /* 重启后按后端现有会话洗一遍持久化 tab：已删除 / 从未落库的空白会话不会留下脏 tab */
        const persisted = readTabs();
        const alive = new Set(sessions.map((session) => session.id));
        const tabs = persisted.openTabIds.filter((id) => alive.has(id));
        const active =
          persisted.activeSessionId && alive.has(persisted.activeSessionId)
            ? persisted.activeSessionId
            : (tabs[0] ?? sessions[0]?.id ?? null);
        set({
          models,
          agents,
          sessions,
          openTabIds: tabs.length > 0 ? tabs : active ? [active] : [],
          loading: false,
        });
        if (active) {
          await get().selectSession(active);
        } else {
          get().newSession();
        }
      } catch {
        set({ loading: false });
      }
    },

    selectSession: async (sessionId) => {
      ensureSubscription(sessionId);
      /* 从 tab / 历史列表 / 回滚等任何入口切会话，都顺手把它挂成 tab（已存在则不动顺序） */
      const tabs = get().openTabIds.includes(sessionId)
        ? get().openTabIds
        : [...get().openTabIds, sessionId];
      set({
        activeSessionId: sessionId,
        openTabIds: tabs,
        historyOpen: false,
        optimized: null,
      });
      if (get().messages[sessionId]) return;

      set({ loading: true });
      try {
        const messages = await api.listMessages(sessionId);
        set({
          messages: { ...get().messages, [sessionId]: messages },
          loading: false,
        });
      } catch {
        set({ loading: false });
        toast.error("会话加载失败");
      }
    },

    newSession: () => {
      const id = `sess-${crypto.randomUUID()}`;
      const session: ChatSession = {
        id,
        title: "新的对话",
        createdAt: nowIso(),
        updatedAt: nowIso(),
        messageCount: 0,
      };
      ensureSubscription(id);
      set({
        sessions: [session, ...get().sessions],
        messages: { ...get().messages, [id]: [] },
        openTabIds: [...get().openTabIds, id],
        activeSessionId: id,
        historyOpen: false,
        draft: "",
        optimized: null,
        optimizeSource: "",
      });
    },

    openTab: async (sessionId) => {
      await get().selectSession(sessionId);
    },

    closeTab: (sessionId) => {
      const { openTabIds, activeSessionId } = get();
      const index = openTabIds.indexOf(sessionId);
      if (index < 0) return;
      const tabs = openTabIds.filter((id) => id !== sessionId);
      if (tabs.length === 0) {
        /* 关掉最后一个 tab：面板不能空着，补一个空白对话（原会话仍留在历史里） */
        set({ openTabIds: [] });
        get().newSession();
        return;
      }
      set({ openTabIds: tabs });
      if (activeSessionId !== sessionId) return;
      void get().selectSession(tabs[Math.min(index, tabs.length - 1)]);
    },

    renameSession: (sessionId, title) => {
      const nextTitle = title.trim();
      if (!nextTitle) return;
      set({
        sessions: get().sessions.map((session) =>
          session.id === sessionId
            ? { ...session, title: nextTitle, updatedAt: nowIso() }
            : session,
        ),
      });
    },

    deleteSession: (sessionId) => {
      const title = get().sessions.find((session) => session.id === sessionId)?.title;
      const rest = get().sessions.filter((session) => session.id !== sessionId);
      const messages = { ...get().messages };
      delete messages[sessionId];
      subscriptions.get(sessionId)?.();
      subscriptions.delete(sessionId);
      set({
        sessions: rest,
        messages,
        openTabIds: get().openTabIds.filter((id) => id !== sessionId),
      });
      /* 真·删除会话走全局 toast（与新增/更新连接一致）；只关 tab 不提示 */
      if (title) toast.success("已删除会话", title);
      if (get().activeSessionId !== sessionId) return;
      if (rest.length > 0) {
        void get().selectSession(rest[0].id);
      } else {
        get().newSession();
      }
    },

    togglePin: (sessionId) =>
      set({
        sessions: get().sessions.map((session) =>
          session.id === sessionId
            ? { ...session, pinned: !session.pinned }
            : session,
        ),
      }),

    setDraft: (draft) => set({ draft }),

    setModel: (modelId) => set({ modelId }),
    setAgent: (agentId) => set({ agentId }),

    send: async (text) => {
      const sessionId = get().activeSessionId;
      const content = text.trim();
      if (!sessionId || !content) return;
      if (get().streamingSessionId === sessionId) return;

      const userMessage: ChatMessage = {
        id: `msg-${crypto.randomUUID()}`,
        sessionId,
        role: "user",
        content,
        status: "done",
        createdAt: nowIso(),
      };

      const sessions = get().sessions.map((session) =>
        session.id === sessionId
          ? {
            ...session,
            title:
              session.title === "新的对话"
                ? content.slice(0, 18)
                : session.title,
            updatedAt: nowIso(),
            messageCount: session.messageCount + 1,
          }
          : session,
      );

      set({
        sessions,
        messages: {
          ...get().messages,
          [sessionId]: [...(get().messages[sessionId] ?? []), userMessage],
        },
        draft: "",
        optimized: null,
      });

      ensureSubscription(sessionId);

      const activeServer = Object.values(useServerStore.getState().runtimes).find(
        (runtime) => runtime.status === "connected",
      );

      try {
        const { messageId } = await api.sendMessage({
          sessionId,
          content,
          modelId: get().modelId,
          agentId: get().agentId,
          serverId: activeServer?.serverId,
        });

        const assistantMessage: ChatMessage = {
          id: messageId,
          sessionId,
          role: "assistant",
          content: "",
          status: "queued",
          createdAt: nowIso(),
          model: get().modelId,
          agentId: get().agentId,
        };

        set({
          messages: {
            ...get().messages,
            [sessionId]: [
              ...(get().messages[sessionId] ?? []),
              assistantMessage,
            ],
          },
          streamingSessionId: sessionId,
        });
      } catch {
        toast.error("发送失败", "AI 服务暂不可用，请稍后重试");
      }
    },

    stop: async () => {
      const sessionId = get().streamingSessionId;
      if (!sessionId) return;
      set({
        streamingSessionId: null,
        messages: {
          ...get().messages,
          [sessionId]: (get().messages[sessionId] ?? []).map((message) =>
            message.status === "streaming" || message.status === "queued"
              ? { ...message, status: "stopped" }
              : message,
          ),
        },
      });
      await api.stopGeneration(sessionId);
    },

    retry: async (messageId) => {
      const sessionId = get().activeSessionId;
      if (!sessionId) return;
      const list = get().messages[sessionId] ?? [];
      const index = list.findIndex((message) => message.id === messageId);
      if (index < 0) return;

      // 对 AI 消息重试时，回到它之前最近的一条用户提问重新生成
      let targetIndex = index;
      if (list[index].role === "assistant") {
        targetIndex = -1;
        for (let i = index - 1; i >= 0; i -= 1) {
          if (list[i].role === "user") {
            targetIndex = i;
            break;
          }
        }
        if (targetIndex < 0) return;
      } else if (list[index].role !== "user") {
        return;
      }

      const target = list[targetIndex];
      if (get().streamingSessionId) await get().stop();
      set({
        messages: { ...get().messages, [sessionId]: list.slice(0, targetIndex) },
      });
      await get().send(target.content);
    },

    rollback: async (messageId) => {
      const sessionId = get().activeSessionId;
      if (!sessionId) return;
      const list = get().messages[sessionId] ?? [];
      const index = list.findIndex((message) => message.id === messageId);
      if (index < 0) return;

      if (get().streamingSessionId) await get().stop();
      // Mock 后端不返回归档数，先按本地消息数计算；接 Java 后以服务端为准
      const localArchived = list.length - index - 1;
      const result = await api.rollbackSession(sessionId, messageId);
      set({
        messages: { ...get().messages, [sessionId]: list.slice(0, index + 1) },
      });
      toast.success(
        "已回滚到该消息",
        `归档 ${Math.max(result.archived, localArchived)} 条，可继续在此基础上追问`,
      );
    },

    optimize: async () => {
      const draft = get().draft.trim();
      if (!draft) {
        toast.info("先写下你想问的问题", "优化器需要一段原始描述");
        return;
      }
      set({ optimizing: true, optimizeSource: draft });
      try {
        const result = await api.optimizePrompt(draft);
        set({ optimized: result, optimizing: false });
      } catch {
        set({ optimizing: false });
        toast.error("提示词优化失败");
      }
    },

    adoptOptimized: () => {
      const optimized = get().optimized;
      if (!optimized) return;
      set({ draft: optimized.optimized, optimized: null });
    },

    discardOptimized: () => set({ optimized: null }),

    clearOptimized: () => set({ optimized: null }),

    setHistoryOpen: (historyOpen) => set({ historyOpen }),
    setHistoryQuery: (historyQuery) => set({ historyQuery }),

    markAwaiting: (sessionId) => {
      const list = get().messages[sessionId] ?? [];
      const last = list[list.length - 1];
      if (!last || last.role !== "assistant") return;
      set({
        messages: {
          ...get().messages,
          [sessionId]: patchMessage(list, last.id, {
            status: "awaiting-approval",
          }),
        },
      });
    },
  };
});

/* tab 列表 / 活动项变动时落盘；其余状态（消息流、草稿）不写，避免高频序列化 */
let tabsWritten = "";
useChatStore.subscribe((state) => {
  const snapshot: TabSnapshot = {
    openTabIds: state.openTabIds,
    activeSessionId: state.activeSessionId,
  };
  const key = JSON.stringify(snapshot);
  if (key === tabsWritten) return;
  tabsWritten = key;
  writeTabs(snapshot);
});
