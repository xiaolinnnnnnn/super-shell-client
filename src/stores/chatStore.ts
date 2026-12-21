import { create } from "zustand";
import type { AgentInfo, ModelInfo, PromptOptimizeResult } from "../types/ai";
import type { ChatMessage, ChatSession } from "../types/chat";
import { api } from "../services/api";
import { useServerStore } from "./serverStore";
import { useTerminalStore } from "./terminalStore";
import { useUiStore } from "./uiStore";
import { ensureRemoteSession, forgetRemoteSession, getRemoteSession, rememberRemoteSession, replaceRemoteSession, runAgentTurn } from "./agentTurn";
import { toast } from "./toastStore";
import { isSessionInvalidError, resolveRemoteId, settleProcess } from "../utils/chatState";
import { userFacingMessage } from "../utils/userMessage";
import { readRaw, writeRaw } from "../utils/dualCache";

/** 当前流式请求的中止句柄（http 模式下用于「停止生成」） */
let activeAbort: AbortController | null = null;

/** 取当前活动终端的后端会话 id：Agent 通过它在我们连着的机器上执行命令 */
function resolveTerminalSessionId(): string | undefined {
  const { tabs, panes, activePaneId } = useTerminalStore.getState();
  const pane = panes.find((item) => item.id === activePaneId);
  const tab = tabs.find((item) => item.id === pane?.activeTabId);
  return tab?.status === "ready" ? tab.id : undefined;
}

const subscriptions = new Map<string, () => void>();

/* ---------- 已开 tab 的本地持久化 ----------
 * 只存 id 列表与活动项：消息与会话本身以后端为准，重启时拿不到后会被洗掉，
 * 因此不会堆积“从未发言的空白 tab”。 */
const TABS_KEY = "xl.chat.tabs.v1";
const DRAFT_KEY = "xl.chat.draft.v1";

interface TabSnapshot {
  openTabIds: string[];
  activeSessionId: string | null;
}

function readTabs(): TabSnapshot {
  try {
    const raw = readRaw(TABS_KEY);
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
    writeRaw(TABS_KEY, JSON.stringify(snapshot));
  } catch {
    /* 存储满 / 隐私模式下写入失败不影响会话本身 */
  }
}

/** 上次关闭客户端前输入但未发送的 AI 草稿（双级缓存） */
function readDraft(): string {
  try {
    const raw = readRaw(DRAFT_KEY);
    if (!raw) return "";
    const parsed = JSON.parse(raw) as { draft?: unknown };
    return typeof parsed.draft === "string" ? parsed.draft : "";
  } catch {
    return "";
  }
}

function writeDraft(draft: string) {
  try {
    writeRaw(DRAFT_KEY, JSON.stringify({ draft }));
  } catch {
    /* 存储失败不影响当前输入 */
  }
}

/**
 * 本地会话 → 后端会话 id 的唯一解析口（实现在纯函数层，见 utils/chatState）。
 *
 * <p>历史会话的 id 就是后端 `chat_session.id`（列表从数据库拉回来的），可以直接用；
 * 纯本地草稿（`sess-*` 且还没发过消息）返回 undefined —— 后端没有这条记录，
 * 删除 / 重命名 / 拉消息都应当直接跳过，而不是拿本地 id 去碰运气。
 */
function remoteIdOfSession(session: ChatSession): string | undefined {
  return resolveRemoteId(session, getRemoteSession(session.id));
}

/** 按 id 取会话，拿不到就当草稿处理 */
function remoteIdOf(sessions: ChatSession[], sessionId: string): string | undefined {
  const session = sessions.find((item) => item.id === sessionId);
  return session ? remoteIdOfSession(session) : getRemoteSession(sessionId);
}

const nowIso = () => new Date().toISOString();

/** 模型目录是否与当前一致（一致时不写回，避免热更新轮询触发无意义重渲染） */
function sameModels(a: ModelInfo[], b: ModelInfo[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.label === other.label &&
      item.modelName === other.modelName &&
      item.baseUrl === other.baseUrl &&
      item.completionsPath === other.completionsPath &&
      item.reasoningEffort === other.reasoningEffort &&
      item.hasApiKey === other.hasApiKey &&
      item.apiKeyMasked === other.apiKeyMasked &&
      item.provider === other.provider
    );
  });
}

function sameAgents(a: AgentInfo[], b: AgentInfo[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.label === other.label &&
      item.description === other.description &&
      item.icon === other.icon &&
      (item.modelConfigId ?? null) === (other.modelConfigId ?? null) &&
      Boolean(item.modelReady) === Boolean(other.modelReady)
    );
  });
}

function sameSessions(a: ChatSession[], b: ChatSession[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.remoteId === other.remoteId &&
      item.title === other.title &&
      item.updatedAt === other.updatedAt &&
      item.createdAt === other.createdAt &&
      item.messageCount === other.messageCount &&
      item.pinned === other.pinned &&
      item.serverId === other.serverId
    );
  });
}

function sameMessages(a: ChatMessage[], b: ChatMessage[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((item, index) => {
    const other = b[index];
    return (
      other !== undefined &&
      item.id === other.id &&
      item.role === other.role &&
      item.content === other.content &&
      item.status === other.status &&
      item.createdAt === other.createdAt &&
      item.model === other.model &&
      item.agentId === other.agentId
    );
  });
}

/** 是否带有仅存在于前端的过程数据（本地生成的思考 / 工具轨迹等），有则不能用库里的纯文本覆盖 */
function hasLocalProcess(list: ChatMessage[]): boolean {
  return list.some(
    (message) =>
      Boolean(message.process) ||
      Boolean(message.meta) ||
      Boolean(message.approvalId) ||
      message.cancelled === true ||
      message.status !== "done",
  );
}

function patchMessage(
  list: ChatMessage[],
  id: string,
  patch: Partial<ChatMessage>,
): ChatMessage[] {
  return list.map((message) =>
    message.id === id ? { ...message, ...patch } : message,
  );
}

/**
 * 把「正在跑」的执行过程就地定格（实现在纯函数层，见 utils/chatState::settleProcess）。
 *
 * <p>折叠区的流光与计时由 `running` 推导，而 `running` 又看 `thinkingActive` /
 * 工具状态 / 子智能体状态这几个不会自动归零的字段 —— 只改 message.status 是不够的。
 */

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
  /**
   * 重新拉一次模型 / 智能体目录，并按目录解析出可用的 agentId。
   *
   * <p>切到 http 模式后目录会从「内置预设」变成「后端装配结果」，沿用旧 id
   * （如 mock 预设的 ops）会把后端不认识的 agentId 发出去；因此设置保存、
   * 发送消息前都要走这里对齐一次。
   *
   * @returns 是否成功拿到目录（网络失败返回 false，保留现有目录等待重试）
   */
  refreshCatalog: (preferredId?: string) => Promise<boolean>;
  /** 重新拉一次后端会话列表（增 / 删 / 改 / 每轮问答结束后都要刷，列表以数据库为准） */
  refreshSessions: () => Promise<boolean>;
  /**
   * 后端恢复后的全量对齐：目录 + 会话列表 + 缺失消息 + 活动会话修正。
   *
   * <p>用于「前端先启动、后端后启动」或后端重启后的自动恢复：
   * 即使 AI 面板从未打开过，也能把数据库中的智能体 / 模型 / 历史会话全部补齐。
   */
  resync: () => Promise<boolean>;
  /**
   * 历史消息热更新：重读打开中的会话消息。
   *
   * <p>跳过正在流式生成的会话以及带有本地过程数据（思考 / 工具 / 子智能体）的消息，
   * 避免覆盖当前轮的富状态；消息内容与本地一致时不写回 state。
   */
  syncMessages: () => Promise<boolean>;
  /** 把后端 sessionId 绑到本地会话上（首条消息发出后才知道） */
  bindRemoteId: (sessionId: string, remoteId: string) => void;
  selectSession: (sessionId: string) => Promise<void>;
  newSession: () => void;
  /** 在 tab 上切换：已开则激活，未开则新开一个 tab */
  openTab: (sessionId: string) => Promise<void>;
  /** 关闭 tab：仅移出 tab 列表，会话本身保留、无 toast；关掉最后一个则补一个空白对话 */
  closeTab: (sessionId: string) => void;
  renameSession: (sessionId: string, title: string) => void;
  /** 删除会话：先中断本轮，再删本地 + 后端（chat_message / chat_milestone / chat_session） */
  deleteSession: (sessionId: string) => Promise<void>;
  togglePin: (sessionId: string) => void;
  setDraft: (draft: string) => void;
  setModel: (modelId: string) => Promise<void>;
  setAgent: (agentId: string) => void;
  send: (text: string) => Promise<void>;
  stop: () => Promise<void>;
  retry: (messageId: string) => Promise<void>;
  optimize: () => Promise<void>;
  adoptOptimized: () => void;
  discardOptimized: () => void;
  clearOptimized: () => void;
  setHistoryOpen: (open: boolean) => void;
  setHistoryQuery: (query: string) => void;
  markAwaiting: (sessionId: string) => void;
  /** 是否还有更早的历史消息可加载（按会话） */
  hasMoreHistory: Record<string, boolean>;
  /** 加载更早的历史消息（游标 = 当前最老一条消息的 id） */
  loadEarlier: () => Promise<void>;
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

  /**
   * 掐断某个会话正在进行的这一轮 —— 「停止」「关标签」「删会话」唯一的收尾口。
   *
   * <p>三件事必须都做，缺一件就会留下「看起来停了，其实还在跑」的假象：
   * <ol>
   *   <li>断开浏览器侧读取（abort），否则流还能读到帧、界面还能继续长；</li>
   *   <li>把本地过程就地定格（{@link settleProcess}），流光与计时立刻停；</li>
   *   <li>调后端 `chat_cancel`，让它标记 → 断流 → 中断线程 → 回滚半截历史。</li>
   * </ol>
   * 第 3 步不判断「前端是否还在流」：前端标记可能已经丢了（比如刚切过 tab），
   * 后端却仍有一轮在跑，无条件发一次取消是幂等的。
   */
  const interruptSession = async (sessionId: string, reason?: string) => {
    if (get().streamingSessionId === sessionId) {
      activeAbort?.abort();
      activeAbort = null;
      set({ streamingSessionId: null });
    }

    const list = get().messages[sessionId] ?? [];
    /* 只有真的还在跑的消息才需要定格：已完成的历史不要重写一遍引用（会白刷整列消息） */
    const runningMessages = list.filter(
      (message) => message.status === "streaming" || message.status === "queued",
    );
    if (runningMessages.length > 0) {
      const finishedAt = Date.now();
      set({
        messages: {
          ...get().messages,
          [sessionId]: list.map((message) =>
            message.status === "streaming" || message.status === "queued"
              ? {
                ...message,
                status: "stopped",
                cancelled: true,
                process: message.process
                  ? settleProcess(message.process, finishedAt)
                  : message.process,
              }
              : message,
          ),
        },
      });
    }

    /* 旧版 mock/本地通道的中止句柄（http 模式下是空操作） */
    void api.stopGeneration(sessionId).catch(() => undefined);

    const remoteId = remoteIdOf(get().sessions, sessionId);
    if (!remoteId) return;
    if (reason) console.debug("[chat] 中断会话", sessionId, reason);
    try {
      await api.cancelChat?.(remoteId);
    } catch {
      /* 取消失败 / 本来就没在跑：本地已经是停止态，不需要打扰用户 */
    }
  };

  /**
   * 把一个会话从前端彻底抹掉：会话表、消息表、订阅都清。
   *
   * <p>只用于「本地草稿」这类后端没有记录的会话；有 remoteId 的会话要走 deleteSession
   * 才能连带清理数据库。
   */
  const dropLocalSession = (sessionId: string) => {
    const messages = { ...get().messages };
    delete messages[sessionId];
    subscriptions.get(sessionId)?.();
    subscriptions.delete(sessionId);
    forgetRemoteSession(sessionId);
    set({
      sessions: get().sessions.filter((session) => session.id !== sessionId),
      messages,
      openTabIds: get().openTabIds.filter((id) => id !== sessionId),
    });
  };

  /**
   * 拿「这一轮该用哪个后端会话」——已存在的会话**绝不能**再 create 一次。
   *
   * <p>历史会话的 id 本身就是后端 id，但 agentTurn 的缓存表只记「本进程内新建的草稿」。
   * 以前这里直接调 `ensureRemoteSession`，于是从数据库打开的会话每发一条消息就
   * 新建一个后端会话：duplicate 的 chat_session 行越堆越多，而用户当前这条会话里
   * 始终只有自己刚发的那一句 —— 表现就是"历史列表里的会话点开是空的 / 越刷新越多"。
   */
  const ensureRemoteFor = async (
    sessionId: string,
    agentId: string,
    userId: string,
  ): Promise<string> => {
    const known = remoteIdOf(get().sessions, sessionId);
    if (known) {
      rememberRemoteSession(sessionId, known);
      return known;
    }
    return ensureRemoteSession(sessionId, agentId, userId);
  };

  /**
   * 拉取模型配置与智能体目录，并把「当前用户绑定的模型」解析成可用的 modelId。
   *
   * <p>有模型但智能体还没绑定任何模型时（例如历史数据 / 删除了绑定模型后），
   * 自动绑定最近可用的一条，保证界面选中的模型与服务端事实一致。
   */
  const loadCatalog = async (preferredAgentId?: string) => {
    const [models, agents] = await Promise.all([
      api.listModels(),
      api.listAgents(),
    ]);
    const wanted = preferredAgentId ?? get().agentId;
    const resolvedAgent =
      agents.find((agent) => agent.id === wanted) ?? agents[0] ?? null;
    let modelId = "";
    if (resolvedAgent) {
      /* 正式服务下再向智能体配置接口确认一次绑定事实，避免列表与绑定状态不同步 */
      if (useUiStore.getState().settings.apiMode === "http") {
        try {
          const config = await api.getAgentConfig(resolvedAgent.id);
          resolvedAgent.modelConfigId = config.modelConfigId;
          resolvedAgent.modelReady = config.modelReady;
        } catch {
          /* 查询失败时退回列表里的绑定信息 */
        }
      }
      const bound =
        resolvedAgent.modelConfigId &&
        models.some((model) => model.id === resolvedAgent.modelConfigId)
          ? resolvedAgent.modelConfigId
          : "";
      if (bound) {
        modelId = bound;
      } else if (models.length > 0) {
        const fallback = models[0].id;
        if (useUiStore.getState().settings.apiMode === "http") {
          try {
            const config = await api.bindAgentModel(resolvedAgent.id, fallback);
            const boundAgent = {
              ...resolvedAgent,
              modelConfigId: config.modelConfigId ?? fallback,
              modelReady: config.modelReady,
            };
            const index = agents.findIndex((agent) => agent.id === resolvedAgent.id);
            if (index >= 0) agents[index] = boundAgent;
            if (boundAgent.modelConfigId) modelId = boundAgent.modelConfigId;
          } catch {
            /* 自动绑定失败：保留未选模型状态，发送前会再次尝试并给出明确提示 */
          }
        } else {
          const index = agents.findIndex((agent) => agent.id === resolvedAgent.id);
          if (index >= 0) {
            agents[index] = {
              ...resolvedAgent,
              modelConfigId: fallback,
              modelReady: true,
            };
          }
          modelId = fallback;
        }
      }
    }
    return { models, agents, agentId: resolvedAgent?.id ?? "", modelId };
  };

  /** 拉取单个会话的历史消息（本地已有消息则不重复拉取） */
  const loadMessages = async (sessionId: string): Promise<boolean> => {
    const state = get();
    if (state.messages[sessionId] !== undefined) return true;
    const remoteId = remoteIdOf(state.sessions, sessionId);
    if (!remoteId) {
      /* 草稿会话还没有后端记录：没有历史可拉，直接空列表 */
      set({ messages: { ...get().messages, [sessionId]: [] } });
      return true;
    }
    try {
      const rows = await api.listMessages(remoteId);
      /* 统一把 sessionId 改回本地 id，后续 patchMessage / 滚动定位都按本地 id 走 */
      const messages = rows.map((message) => ({ ...message, sessionId }));
      /* 拉取期间本地可能已经开始发言：已有消息就不覆盖 */
      const current = get().messages[sessionId];
      if (current && current.length > 0) return true;
      set({
        messages: { ...get().messages, [sessionId]: messages },
        hasMoreHistory: { ...get().hasMoreHistory, [sessionId]: messages.length >= 100 },
      });
      return true;
    } catch {
      return false;
    }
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
    draft: readDraft(),
    modelId: "",
    /* 空串 = 尚未按当前目录解析；不能预设某个语义 id，否则切到 http 模式会把它发给后端 */
    agentId: "",
    optimizing: false,
    optimized: null,
    optimizeSource: "",
    historyOpen: false,
    historyQuery: "",
    hasMoreHistory: {},

    init: async () => {
      if (get().models.length > 0) return;
      set({ loading: true });
      try {
        const [catalog, sessions] = await Promise.all([
          loadCatalog(),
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
          models: catalog.models,
          agents: catalog.agents,
          agentId: catalog.agentId,
          modelId: catalog.modelId,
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

    refreshCatalog: async (preferredId) => {
      try {
        const catalog = await loadCatalog(preferredId);
        const state = get();
        const patch: Partial<ChatState> = {};
        if (!sameModels(state.models, catalog.models)) patch.models = catalog.models;
        if (!sameAgents(state.agents, catalog.agents)) patch.agents = catalog.agents;
        if (state.agentId !== catalog.agentId) patch.agentId = catalog.agentId;
        if (state.modelId !== catalog.modelId) patch.modelId = catalog.modelId;
        if (Object.keys(patch).length > 0) set(patch);
        return true;
      } catch {
        /* 后端不可用：保留现有目录，发送消息前还会再兜一次并给出明确提示 */
        return false;
      }
    },

    refreshSessions: async () => {
      /*
       * 列表以数据库为准：后端不可用时**保留**当前列表（返回 false 表示"这次没拿到"），
       * 不能像以前那样用一份本地数组覆盖，否则一次网络抖动就把历史会话全抹掉。
       */
      let rows: ChatSession[];
      try {
        rows = await api.listSessions();
      } catch {
        return false;
      }
      if (!Array.isArray(rows)) return false;

      const pending = new Map(rows.map((row) => [row.id, row]));
      const merged = get().sessions.map((session) => {
        const remoteId = remoteIdOfSession(session);
        const row = remoteId ? pending.get(remoteId) : undefined;
        if (!remoteId || !row) return session;
        pending.delete(remoteId);
        return {
          ...session,
          remoteId,
          title: row.title?.trim() || session.title,
          updatedAt: row.updatedAt ?? session.updatedAt,
          messageCount: row.messageCount ?? session.messageCount,
        };
      });

      /* 后端有、本地没有的（别的客户端建的 / 前端迟到的）补进来；空会话不进列表 */
      for (const row of pending.values()) {
        if ((row.messageCount ?? 0) === 0) continue;
        merged.push({
          id: row.id,
          remoteId: row.id,
          title: row.title?.trim() || "新的对话",
          createdAt: row.createdAt ?? nowIso(),
          updatedAt: row.updatedAt ?? row.createdAt ?? nowIso(),
          messageCount: row.messageCount ?? 0,
        });
      }
      /* 列表未变化时不写回：周期热更新不能每轮都刷新历史抽屉 */
      if (!sameSessions(get().sessions, merged)) set({ sessions: merged });
      return true;
    },

    resync: async () => {
      const [catalogOk, sessionsOk] = await Promise.all([
        get().refreshCatalog(),
        get().refreshSessions(),
      ]);
      if (!catalogOk || !sessionsOk) return false;

      const state = get();
      const alive = new Set(state.sessions.map((session) => session.id));
      const openTabs = state.openTabIds.filter((id) => alive.has(id));
      let active = state.activeSessionId && alive.has(state.activeSessionId)
        ? state.activeSessionId
        : null;

      if (!active) {
        const persisted = readTabs();
        active =
          (persisted.activeSessionId && alive.has(persisted.activeSessionId)
            ? persisted.activeSessionId
            : null) ??
          openTabs[0] ??
          persisted.openTabIds.find((id) => alive.has(id)) ??
          state.sessions[0]?.id ??
          null;
      }

      if (!active) {
        /* 数据库里也没有历史会话：保持一个空白对话（同时修正上次加载失败留下的空状态） */
        if (state.sessions.length === 0) get().newSession();
        return true;
      }

      const nextTabs = openTabs.includes(active) ? openTabs : [...openTabs, active];
      if (
        state.activeSessionId !== active ||
        nextTabs.length !== state.openTabIds.length ||
        nextTabs.some((id, index) => id !== state.openTabIds[index])
      ) {
        set({ activeSessionId: active, openTabIds: nextTabs });
      }

      /* 补齐此前因后端未启动而没拉到的会话消息（流式中的会话不动） */
      const tabs = get().openTabIds;
      const missing = tabs.filter(
        (id) => get().messages[id] === undefined && get().streamingSessionId !== id,
      );
      if (missing.length === 0) return true;
      await Promise.all(missing.map((id) => loadMessages(id)));
      return true;
    },

    syncMessages: async () => {
      const state = get();
      const targets = state.openTabIds.filter((id) => {
        if (state.streamingSessionId === id) return false;
        return state.messages[id] !== undefined;
      });
      let ok = true;
      for (const sessionId of targets) {
        const currentState = get();
        if (currentState.streamingSessionId === sessionId) continue;
        const remoteId = remoteIdOf(currentState.sessions, sessionId);
        if (!remoteId) continue;
        const list = currentState.messages[sessionId] ?? [];
        /* 带本地过程数据（思考 / 工具 / 审批）的消息保留前端富状态，不用数据库纯文本覆盖 */
        if (hasLocalProcess(list)) continue;
        try {
          const rows = await api.listMessages(remoteId);
          const next = rows.map((message) => ({ ...message, sessionId }));
          const latest = get();
          if (latest.streamingSessionId === sessionId) continue;
          const previous = latest.messages[sessionId];
          if (previous === undefined || hasLocalProcess(previous)) continue;
          if (!sameMessages(previous, next)) {
            set({
              messages: { ...latest.messages, [sessionId]: next },
              hasMoreHistory: { ...latest.hasMoreHistory, [sessionId]: next.length >= 100 },
            });
          }
        } catch {
          ok = false;
        }
      }
      return ok;
    },

    bindRemoteId: (sessionId, remoteId) => {
      rememberRemoteSession(sessionId, remoteId);
      set({
        sessions: get().sessions.map((session) =>
          session.id === sessionId ? { ...session, remoteId } : session,
        ),
      });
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
      const ok = await loadMessages(sessionId);
      set({ loading: false });
      if (!ok) toast.error("会话加载失败");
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

      /*
       * 关标签 = 这个会话「不再有人看着」。
       *
       * <p>必须在这里掐断本轮：只把 tab 从列表里摘掉的话，浏览器侧的流式读取还在跑，
       * 后端的心跳也一直写得出去，于是后端会照常把剩下的模型调用与命令全跑完
       * （用户看到的就是"关了标签它还在跑，过一会才停"）。
       */
      void interruptSession(sessionId, "关闭会话窗口");

      /*
       * 关掉的是「从未发言的草稿」：历史列表里本来就不显示它，
       * 标签一关就再无入口 —— 直接丢弃对象，别在内存里堆空会话。
       * 有 remoteId 的会话只关标签、不删数据（它还在数据库里）。
       */
      const closing = get().sessions.find((session) => session.id === sessionId);
      const discardDraft = closing ? resolveRemoteId(closing) === undefined : false;

      const tabs = openTabIds.filter((id) => id !== sessionId);
      if (tabs.length === 0) {
        /* 关掉最后一个 tab：面板不能空着，补一个空白对话（原会话仍留在历史里） */
        set({ openTabIds: [] });
        if (discardDraft) dropLocalSession(sessionId);
        get().newSession();
        return;
      }
      if (discardDraft) dropLocalSession(sessionId);
      else set({ openTabIds: tabs });
      if (activeSessionId !== sessionId) return;
      void get().selectSession(tabs[Math.min(index, tabs.length - 1)]);
    },

    renameSession: (sessionId, title) => {
      const nextTitle = title.trim();
      if (!nextTitle) return;
      const remoteId = remoteIdOf(get().sessions, sessionId);
      /* 先落本地，界面立刻响应；后端失败再提示（标题是纯展示字段，不值得阻塞交互） */
      set({
        sessions: get().sessions.map((session) =>
          session.id === sessionId
            ? { ...session, title: nextTitle, updatedAt: nowIso() }
            : session,
        ),
      });
      if (!remoteId) return;
      void api
        .renameSession?.(remoteId, nextTitle)
        /* 后端会把标题截到 30 字：回读一次让界面与库里一致 */
        .then(() => get().refreshSessions())
        .catch(() => {
          toast.error("重命名失败", "暂时无法保存新名称，刷新后可能恢复原名，请稍后重试");
        });
    },

    deleteSession: async (sessionId) => {
      const title = get().sessions.find((session) => session.id === sessionId)?.title;
      const remoteId = remoteIdOf(get().sessions, sessionId);

      /* 删除前先停：一边删库一边还有线程在写消息，会留下"删不干净"的错觉 */
      void interruptSession(sessionId, "删除会话");

      dropLocalSession(sessionId);
      const rest = get().sessions;

      /*
       * 后端级联清理（chat_message / chat_milestone / chat_session / ADK Session）。
       * 没有 remoteId = 后端还没有这条记录，纯本地草稿，删完即可。
       */
      if (remoteId) {
        try {
          await api.deleteSession?.(remoteId);
          /* 删成功再回读一次：以数据库为准确认它真的没了（也顺带修掉后端计数不一致） */
          void get().refreshSessions();
        } catch (error) {
          toast.error(
            "会话删除失败",
            userFacingMessage(error instanceof Error ? error.message : "", "请稍后重试"),
          );
        }
      }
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

    setModel: async (modelId) => {
      const previous = get().modelId;
      const agentId = get().agentId;
      if (!modelId) {
        set({ modelId: "" });
        return;
      }
      const agent = get().agents.find((item) => item.id === agentId);
      if (agent && agent.modelConfigId === modelId && agent.modelReady) {
        set({ modelId });
        return;
      }
      set({ modelId });
      if (!agentId || useUiStore.getState().settings.apiMode !== "http") return;
      try {
        const config = await api.bindAgentModel(agentId, modelId);
        const resolved = config.modelConfigId ?? modelId;
        set({
          modelId: get().modelId === modelId ? resolved : get().modelId,
          agents: get().agents.map((item) =>
            item.id === agentId
              ? {
                  ...item,
                  modelConfigId: config.modelConfigId,
                  modelReady: config.modelReady,
                }
              : item,
          ),
        });
      } catch (error) {
        if (get().modelId === modelId) set({ modelId: previous });
        toast.error(
          "切换模型失败",
          userFacingMessage(
            error instanceof Error ? error.message : "",
            "请稍后重试",
          ),
        );
      }
    },
    setAgent: (agentId) => set({ agentId }),

    send: async (text) => {
      const content = text.trim();
      if (!content) return;

      /*
       * http 模式下先把 agentId 对齐到后端真实装配的智能体：
       * mock 预设 id（ops / log / audit / author）与空值都不能直接下发，
       * 否则后端 getAiAgentRegisterVO 会抛 E0001「智能体ID不存在」。
       * 这里放在写消息之前，解析不到就直接提示，避免留下一条没有回复的用户消息。
       */
      const useHttp = useUiStore.getState().settings.apiMode === "http";
      let agentId = get().agentId;
      if (useHttp) {
        const known = agentId && get().agents.some((agent) => agent.id === agentId);
        if (!known) {
          await get().refreshCatalog();
          agentId = get().agentId;
        }
        if (!agentId) {
          toast.error("没有可用的 AI 助手", "请检查服务连接后重试");
          return;
        }
        if (get().models.length === 0) {
          toast.error("尚未配置模型", "请点击模型栏中的「添加模型」完成配置后再试");
          return;
        }
        if (!get().modelId) {
          await get().refreshCatalog(agentId);
          agentId = get().agentId;
        }
        if (!get().modelId) {
          toast.error("尚未选择模型", "请先在模型栏选择一个可用模型");
          return;
        }
      }

      /*
       * 没有任何活动会话时自动新建：init 尚未完成 / 失败，或状态被清空时，
       * 用户直接在输入框回车（或点空态快捷提示）也应该能新建会话并继续对话，
       * 而不是静默丢弃这条消息。
       */
      if (!get().activeSessionId) {
        get().newSession();
      }
      const sessionId = get().activeSessionId;
      if (!sessionId) return;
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

      /* http 模式：星云后端流式对话（带思考 / 工具过程），失败自动降级 */
      if (useHttp) {
        const userId = "default";
        const assistantId = `msg-${crypto.randomUUID()}`;
        const startedAt = Date.now();
        const controller = new AbortController();
        activeAbort = controller;

        const assistant: ChatMessage = {
          id: assistantId,
          sessionId,
          role: "assistant",
          content: "",
          status: "streaming",
          createdAt: nowIso(),
          model: get().modelId,
          agentId,
          process: {
            thinking: "",
            thinkingActive: true,
            tools: [],
            subAgents: [],
            step: { current: 0 },
            startedAt,
          },
        };

        set({
          messages: {
            ...get().messages,
            [sessionId]: [...(get().messages[sessionId] ?? []), assistant],
          },
          streamingSessionId: sessionId,
        });

        const patch = (updater: (message: ChatMessage) => ChatMessage) =>
          set((state) => ({
            messages: {
              ...state.messages,
              [sessionId]: (state.messages[sessionId] ?? []).map((message) =>
                message.id === assistantId ? updater(message) : message,
              ),
            },
          }));

        const runTurn = () => runAgentTurn({
          sessionId,
          assistantId,
          agentId,
          userId,
          message: content,
          terminalSessionId: resolveTerminalSessionId(),
          /** 首次发送前需要拿到后端会话 id */
          ensureRemoteSession: () => ensureRemoteFor(sessionId, agentId, userId),
          /* 一拿到后端 id 就绑到会话上：中途关标签 / 删会话才有 id 可取消 */
          onRemoteSession: (remoteId) => get().bindRemoteId(sessionId, remoteId),
          patch,
          signal: controller.signal,
        });

        let result = await runTurn();

        /*
         * 后端会话失效（服务重启后 ADK 会话只活在内存里、或历史会话被清理）：
         * 丢掉旧 id 换一个新会话重试一次，用户不该为这种情况手动新建对话。
         * 注意历史会话的 id 本身就是后端 id，光清缓存不够，必须显式绑定新 id。
         */
        if (!result.ok && !result.stopped && isSessionInvalidError(result.error)) {
          try {
            const freshId = await replaceRemoteSession(sessionId, agentId, userId);
            get().bindRemoteId(sessionId, freshId);
            result = await runTurn();
          } catch {
            /* 换会话也失败：保留上一次的错误提示 */
          }
        }

        /* 本地仍是草稿 id 时，用量刚拿到的后端 id 兜底绑定（ensureRemoteSession 命中缓存时不会再回调） */
        if (result.remoteSessionId) get().bindRemoteId(sessionId, result.remoteSessionId);

        if (activeAbort === controller) activeAbort = null;
        set({ streamingSessionId: null });
        if (result.fallback) {
          toast.info("已切换为普通模式", "本次将一次性显示完整回复");
        }
        if (!result.ok && !result.stopped) {
          toast.error("AI 回复失败", userFacingMessage(result.error, "请稍后重试"));
        }
        /* 标题 / 消息数 / 时间戳都由后端维护，一轮结束就同步一次列表 */
        void get().refreshSessions();
        return;
      }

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
      /* 本地定格 + 断流 + 通知后端，全部收在 interruptSession 里，与关标签走同一条路 */
      await interruptSession(sessionId, "用户点击停止");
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

    optimize: async () => {
      const draft = get().draft.trim();
      if (!draft) {
        toast.info("先写下你想问的问题", "优化器需要一段原始描述");
        return;
      }
      const sessionId = get().activeSessionId;
      const remoteSessionId = sessionId
        ? remoteIdOf(get().sessions, sessionId)
        : undefined;
      set({ optimizing: true, optimizeSource: draft });
      try {
        const result = await api.optimizePrompt({
          prompt: draft,
          sessionId: remoteSessionId,
          agentId: get().agentId || undefined,
          terminalSessionId: resolveTerminalSessionId(),
        });
        set({ optimized: result, optimizing: false });
      } catch (error) {
        set({ optimizing: false });
        toast.error(
          "提示词优化失败",
          userFacingMessage(
            error instanceof Error ? error.message : "",
            "请稍后重试",
          ),
        );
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

    loadEarlier: async () => {
      const sessionId = get().activeSessionId;
      if (!sessionId) return;
      const list = get().messages[sessionId] ?? [];
      const oldest = list.find((message) => message.role === "user" || message.role === "assistant");
      /* 只有后端来的消息（纯数字 id）才能当游标；本地新发的 msg-xxx 不行 */
      if (!oldest || !/^\d+$/.test(oldest.id)) {
        set({ hasMoreHistory: { ...get().hasMoreHistory, [sessionId]: false } });
        toast.info("没有更早的消息了");
        return;
      }
      const remoteId = remoteIdOf(get().sessions, sessionId);
      if (!remoteId) {
        set({ hasMoreHistory: { ...get().hasMoreHistory, [sessionId]: false } });
        toast.info("没有更早的消息了");
        return;
      }
      const rows =
        (await api.listMessagesBefore?.(remoteId, oldest.id, 30)) ?? [];
      if (rows.length === 0) {
        set({ hasMoreHistory: { ...get().hasMoreHistory, [sessionId]: false } });
        toast.info("没有更早的消息了");
        return;
      }
      set({
        messages: {
          ...get().messages,
          [sessionId]: [...rows.map((row) => ({ ...row, sessionId })), ...list],
        },
        hasMoreHistory: { ...get().hasMoreHistory, [sessionId]: rows.length >= 30 },
      });
    },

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

/* tab 列表 / 活动项 / 未发送草稿变动时落盘；消息流不写，避免高频序列化 */
let tabsWritten = "";
let draftWritten = readDraft();
useChatStore.subscribe((state) => {
  const snapshot: TabSnapshot = {
    openTabIds: state.openTabIds,
    activeSessionId: state.activeSessionId,
  };
  const key = JSON.stringify(snapshot);
  if (key !== tabsWritten) {
    tabsWritten = key;
    writeTabs(snapshot);
  }
  if (state.draft !== draftWritten) {
    draftWritten = state.draft;
    writeDraft(state.draft);
  }
});

/** 启动时 data 目录回填 localStorage 后，把持久化草稿恢复进 store（由 main.tsx 在首帧前调用） */
export function restoreChatDraft(): void {
  const draft = readDraft();
  draftWritten = draft;
  if (useChatStore.getState().draft !== draft) {
    useChatStore.setState({ draft });
  }
}
