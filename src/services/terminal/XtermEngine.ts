import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { SerializeAddon } from "@xterm/addon-serialize";
import { WebglAddon } from "@xterm/addon-webgl";
import "@xterm/xterm/css/xterm.css";
import type { AppSettings } from "../../types/settings";
import type { ThemeName } from "../../stores/uiStore";
import { getApiSnapshot } from "../api";
import { matchShortcut } from "../../utils/shortcutKeys";
import type { SuperShellApi } from "../../types/api";
import {
  buildTerminalOptions,
  normalizePaste,
  readClipboardText,
  writeClipboardText,
} from "./terminalOptions";
import { resolveTerminalTheme } from "./terminalThemes";

export interface SearchState {
  caseSensitive: boolean;
  regex: boolean;
  wholeWord: boolean;
}

export interface SearchResultState {
  resultIndex: number;
  resultCount: number;
}

export interface TerminalEngineHooks {
  /** Ctrl+F / 工具栏按钮：请求打开查找条 */
  onSearchRequest?: () => void;
  /** 右键：由组件决定弹菜单还是直接粘贴 */
  onContextMenu?: (event: MouseEvent) => void;
  /** 需要在发送前确认（多行 / 超长粘贴）时由组件拦截 */
  onPasteRequest?: (text: string, send: () => void) => void;
  onBell?: () => void;
  onTitleChange?: (title: string) => void;
  /** 前台是否有进程在跑（标签忙碌态 / 关闭确认） */
  onBusyChange?: (busy: boolean) => void;
  /** 终端断开（闲置回收 / SSH 掉线）：上层把标签置灰、提示用户，并按设置决定是否自动重连 */
  onDisconnected?: (reason: string) => void;
}

export interface TerminalEngineInit {
  tabId: string;
  settings: AppSettings;
  appearance: ThemeName;
  hooks?: TerminalEngineHooks;
}

const RESIZE_DEBOUNCE_MS = 80;

/**
 * 一个标签对应一个 xterm 实例，生命周期与"终端会话"绑定，而不是与 React 组件绑定。
 *
 * 关键设计（对齐 VS Code `TerminalInstance`）：
 * - 实例常驻注册表；分组拖拽导致组件重挂载时，只把 DOM 容器搬家，不重建实例，
 *   scrollback / 运行中的进程输出都不丢；
 * - ResizeObserver + 去重：只有 cols/rows 真的变了才向后端发 resize；
 * - 主题 / 字体只热更新 options，不清屏。
 */
export class XtermEngine {
  readonly term: Terminal;
  /** xterm 的外层容器，挂到任意宿主节点上 */
  readonly element: HTMLDivElement;

  private readonly tabId: string;
  /** 创建时快照的传输实现：切换服务端模式不影响已建立的会话 */
  private readonly transport: SuperShellApi;
  private readonly fitAddon = new FitAddon();
  private readonly searchAddon = new SearchAddon();
  private readonly serializeAddon = new SerializeAddon();
  private webglAddon: WebglAddon | null = null;

  private host: HTMLElement | null = null;
  private settings: AppSettings;
  private appearance: ThemeName;
  private hooks: TerminalEngineHooks;

  private readonly disposables: Array<{ dispose(): void }> = [];
  private resizeObserver: ResizeObserver | null = null;
  private fitTimer = 0;
  private lastSentSize = { cols: 0, rows: 0 };
  private selectionCache = "";
  private disposed = false;
  private searchState: SearchState = {
    caseSensitive: false,
    regex: false,
    wholeWord: false,
  };
  private searchResultListeners = new Set<(state: SearchResultState) => void>();
  private unsubData: (() => void) | null = null;
  private unsubBusy: (() => void) | null = null;
  private unsubClosed: (() => void) | null = null;
  private zoomOffset = 0;
  private currentTitle = "";

  constructor(init: TerminalEngineInit) {
    this.tabId = init.tabId;
    this.transport = getApiSnapshot();
    this.settings = init.settings;
    this.appearance = init.appearance;
    this.hooks = init.hooks ?? {};

    this.element = document.createElement("div");
    this.element.className = "xl-terminal__screen";
    this.element.dataset.tabId = init.tabId;

    const initialTheme = resolveTerminalTheme(
      init.settings.terminalTheme,
      init.appearance,
    );
    this.term = new Terminal({
      ...buildTerminalOptions(init.settings),
      theme: initialTheme,
    });
    if (initialTheme.background) {
      this.element.style.setProperty("--xl-terminal-bg", initialTheme.background);
    }

    this.term.loadAddon(this.fitAddon);
    this.term.loadAddon(this.searchAddon);
    this.term.loadAddon(this.serializeAddon);
    this.term.loadAddon(
      new WebLinksAddon((event, uri) => {
        event.preventDefault();
        void openExternal(uri);
      }),
    );

    this.term.open(this.element);
    this.loadUnicode();
    this.loadRenderer();

    this.disposables.push(
      this.term.onData((data) => void this.transport.writeTerminal(this.tabId, data)),
      this.term.onTitleChange((title) => {
        this.currentTitle = title;
        this.hooks.onTitleChange?.(title);
      }),
      this.term.onBell(() => this.hooks.onBell?.()),
      this.searchAddon.onDidChangeResults(({ resultIndex, resultCount }) => {
        for (const listener of this.searchResultListeners) {
          listener({ resultIndex, resultCount });
        }
      }),
      this.term.onSelectionChange(() => {
        this.selectionCache = this.term.getSelection();
      }),
      this.term.onResize(() => this.pushSize()),
    );

    this.term.attachCustomKeyEventHandler((event) => this.handleKey(event));
    this.element.addEventListener("contextmenu", this.onContextMenu);
    this.element.addEventListener("wheel", this.onWheel, { passive: false });
    this.element.addEventListener("mouseup", this.onMouseUp);

    this.unsubData = this.transport.onTerminalData(this.tabId, (chunk) =>
      this.term.write(chunk),
    );
    this.unsubBusy = this.transport.onTerminalBusy(this.tabId, (busy) =>
      this.hooks.onBusyChange?.(busy),
    );
    this.unsubClosed = this.transport.onTerminalClosed(this.tabId, (reason) =>
      this.hooks.onDisconnected?.(reason),
    );
  }

  /* ---------------- DOM / 生命周期 ---------------- */

  attach(host: HTMLElement): void {
    if (this.disposed) return;
    if (this.element.parentElement !== host) host.appendChild(this.element);
    this.host = host;
    this.observe(host);
    this.fit();
  }

  detach(): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = null;
    this.host = null;
    this.element.remove();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    window.clearTimeout(this.fitTimer);
    this.resizeObserver?.disconnect();
    this.element.removeEventListener("contextmenu", this.onContextMenu);
    this.element.removeEventListener("wheel", this.onWheel);
    this.element.removeEventListener("mouseup", this.onMouseUp);
    this.unsubData?.();
    this.unsubBusy?.();
    this.unsubClosed?.();
    for (const disposable of this.disposables) disposable.dispose();
    this.disposables.length = 0;
    this.searchResultListeners.clear();
    try {
      this.webglAddon?.dispose();
    } catch {
      // WebGL 上下文可能已丢失
    }
    this.webglAddon = null;
    this.term.dispose();
  }

  private observe(host: HTMLElement): void {
    this.resizeObserver?.disconnect();
    this.resizeObserver = new ResizeObserver(() => {
      window.clearTimeout(this.fitTimer);
      this.fitTimer = window.setTimeout(() => this.fit(), RESIZE_DEBOUNCE_MS);
    });
    this.resizeObserver.observe(host);
  }

  /* ---------------- 渲染器 / 编码 ---------------- */

  private loadUnicode(): void {
    try {
      this.term.loadAddon(new Unicode11Addon());
      this.term.unicode.activeVersion = "11";
    } catch {
      // 不支持时保持 xterm 默认 Unicode 6
    }
  }

  private loadRenderer(): void {
    if (this.settings.rendererType !== "webgl") return;
    try {
      const addon = new WebglAddon();
      addon.onContextLoss(() => {
        addon.dispose();
        this.webglAddon = null;
      });
      this.term.loadAddon(addon);
      this.webglAddon = addon;
    } catch {
      // WebGL 不可用（虚拟机 / 软件渲染）→ 自动回退 DOM 渲染
      this.webglAddon = null;
    }
  }

  /* ---------------- 尺寸 ---------------- */

  fit(): void {
    if (this.disposed || !this.host) return;
    if (this.host.clientWidth === 0 || this.host.clientHeight === 0) return;
    try {
      this.fitAddon.fit();
    } catch {
      // 容器尚未完成布局，下一次 ResizeObserver 会重试
    }
  }

  /** 只在 cols/rows 变化时向后端同步，避免重复 resize 让 shell 重绘 prompt */
  private pushSize(): void {
    const { cols, rows } = this.term;
    if (cols <= 0 || rows <= 0) return;
    if (cols === this.lastSentSize.cols && rows === this.lastSentSize.rows) return;
    this.lastSentSize = { cols, rows };
    void this.transport.resizeTerminal(this.tabId, cols, rows);
  }

  /* ---------------- 设置热更新 ---------------- */

  updateSettings(settings: AppSettings): void {
    const previous = this.settings;
    this.settings = settings;

    if (
      previous.terminalFontSize !== settings.terminalFontSize ||
      previous.terminalLineHeight !== settings.terminalLineHeight ||
      previous.terminalLetterSpacing !== settings.terminalLetterSpacing ||
      previous.cursorStyle !== settings.cursorStyle ||
      previous.cursorBlink !== settings.cursorBlink ||
      previous.scrollback !== settings.scrollback ||
      previous.drawBoldTextInBrightColors !== settings.drawBoldTextInBrightColors ||
      previous.minimumContrastRatio !== settings.minimumContrastRatio ||
      previous.smoothScroll !== settings.smoothScroll ||
      previous.bellStyle !== settings.bellStyle
    ) {
      this.term.options = {
        ...buildTerminalOptions(settings),
        theme: resolveTerminalTheme(settings.terminalTheme, this.appearance),
        fontSize: Math.max(6, settings.terminalFontSize + this.zoomOffset),
      };
      this.fit();
    }

    if (previous.terminalTheme !== settings.terminalTheme) {
      this.applyTheme(this.appearance, settings.terminalTheme);
    }
  }

  updateAppearance(appearance: ThemeName): void {
    this.appearance = appearance;
    this.applyTheme(appearance, this.settings.terminalTheme);
  }

  private applyTheme(appearance: ThemeName, themeId: string): void {
    const theme = resolveTerminalTheme(themeId, appearance);
    this.term.options.theme = theme;
    /* 视口 / 滚动条槽跟随方案底色（CSS 变量由 .xterm-viewport 消费） */
    if (theme.background) {
      this.element.style.setProperty("--xl-terminal-bg", theme.background);
    }
  }

  setHooks(hooks: TerminalEngineHooks): void {
    this.hooks = hooks;
  }

  /* ---------------- 输入 / 键位 ---------------- */

  private handleKey(event: KeyboardEvent): boolean {
    if (event.type !== "keydown") return true;
    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();

    /* 应用级快捷键优先于 shell：xterm 会 stopPropagation，window 收不到，
     * 这里转成语义事件交给主视图执行（等同 VS Code keybinding 服务）。 */
    const shortcut = matchShortcut(event);
    if (shortcut) {
      event.preventDefault();
      event.stopPropagation();
      window.dispatchEvent(
        new CustomEvent("xl:shortcut", { detail: shortcut }),
      );
      return false;
    }

    if (mod && !event.shiftKey && !event.altKey && key === "f") {
      event.preventDefault();
      this.hooks.onSearchRequest?.();
      return false;
    }

    if (mod && event.shiftKey && !event.altKey) {
      if (key === "c") {
        event.preventDefault();
        void this.copySelection();
        return false;
      }
      if (key === "v") {
        event.preventDefault();
        void this.paste();
        return false;
      }
    }

    // Ctrl+C：有选区时复制（VS Code Windows 默认），无选区保持 SIGINT
    if (mod && !event.shiftKey && !event.altKey && key === "c") {
      if (this.hasSelection()) {
        event.preventDefault();
        void this.copySelection();
        return false;
      }
      return true;
    }

    // Ctrl+V：直接粘贴（终端里不会触发浏览器默认粘贴到隐藏 textarea）
    if (mod && !event.shiftKey && !event.altKey && key === "v") {
      event.preventDefault();
      void this.paste();
      return false;
    }

    if (event.shiftKey && !mod && event.key === "Insert") {
      event.preventDefault();
      void this.paste();
      return false;
    }

    // 字体缩放：Ctrl+= / Ctrl+- / Ctrl+0（electerm / VS Code 的 fontZoom 命令）
    if (mod && !event.shiftKey && !event.altKey) {
      if (key === "=" || key === "+") {
        event.preventDefault();
        this.zoom(1);
        return false;
      }
      if (key === "-" || key === "_") {
        event.preventDefault();
        this.zoom(-1);
        return false;
      }
      if (key === "0") {
        event.preventDefault();
        this.resetZoom();
        return false;
      }
    }

    return true;
  }

  /* ---------------- 右键 / 滚轮 ---------------- */

  private onContextMenu = (event: MouseEvent): void => {
    const behavior = this.settings.rightClickBehavior;
    if (behavior === "paste") {
      event.preventDefault();
      void this.paste();
      return;
    }
    if (behavior === "selectWord") {
      const maybe = this.term as unknown as { selectWordAtCursor?: () => void };
      maybe.selectWordAtCursor?.();
    }
    // context / selectWord：交给组件弹菜单（菜单内含复制 / 粘贴 / 清屏等）
    event.preventDefault();
    this.hooks.onContextMenu?.(event);
  };

  /* 选中即复制：在鼠标松开时写剪贴板，避免拖选过程中反复写（electerm 同款） */
  private onMouseUp = (): void => {
    if (!this.settings.copyOnSelect) return;
    if (!this.hasSelection()) return;
    void this.copySelection();
  };

  private onWheel = (event: WheelEvent): void => {
    if (!(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    this.zoom(event.deltaY < 0 ? 1 : -1);
  };

  /* ---------------- 剪贴板 ---------------- */

  hasSelection(): boolean {
    return this.term.hasSelection() || this.selectionCache.length > 0;
  }

  getSelection(): string {
    return this.term.getSelection() || this.selectionCache;
  }

  async copySelection(): Promise<boolean> {
    const text = this.getSelection()
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((line) => line.replace(/[ \t]+$/, ""))
      .join("\n")
      .replace(/^\n+|\n+$/g, "");
    if (!text) return false;
    return writeClipboardText(text);
  }

  async paste(): Promise<void> {
    const raw = await readClipboardText();
    if (!raw) return;
    const text = normalizePaste(raw);
    if (!text) return;
    const send = () => {
      void this.transport.writeTerminal(this.tabId, text);
      this.focus();
    };
    if (this.settings.confirmMultilinePaste) {
      this.hooks.onPasteRequest?.(text, send);
      return;
    }
    send();
  }

  sendInput(text: string): void {
    if (!text) return;
    void this.transport.writeTerminal(this.tabId, text);
    this.focus();
  }

  /* ---------------- 操作 ---------------- */

  focus(): void {
    this.term.focus();
  }

  /** 清屏：先清本地再让 shell 重画提示符（Ctrl+L），避免清掉 shell 上下文 */
  clear(): void {
    this.sendInput("\x0c");
  }

  clearScrollback(): void {
    this.term.clear();
  }

  selectAll(): void {
    this.term.selectAll();
  }

  zoom(delta: number): void {
    const next = Math.min(
      100,
      Math.max(6, this.settings.terminalFontSize + this.zoomOffset + delta),
    );
    this.zoomOffset = next - this.settings.terminalFontSize;
    this.term.options.fontSize = next;
    this.fit();
  }

  resetZoom(): void {
    this.zoomOffset = 0;
    this.term.options.fontSize = this.settings.terminalFontSize;
    this.fit();
  }

  get fontSize(): number {
    return this.term.options.fontSize ?? this.settings.terminalFontSize;
  }

  /* ---------------- 查找 ---------------- */

  setSearchState(patch: Partial<SearchState>): void {
    this.searchState = { ...this.searchState, ...patch };
  }

  private searchOptions(): ISearchOptions {
    return {
      caseSensitive: this.searchState.caseSensitive,
      regex: this.searchState.regex,
      wholeWord: this.searchState.wholeWord,
      incremental: false,
      decorations: {
        matchBackground: "#9e6a03",
        matchBorder: "#9e6a03",
        matchOverviewRuler: "#a0a0a0",
        activeMatchBackground: "#f5a623",
        activeMatchBorder: "#f5a623",
        activeMatchColorOverviewRuler: "#f5a623",
      },
    };
  }

  findNext(query: string): boolean {
    if (!query) return false;
    return this.searchAddon.findNext(query, this.searchOptions());
  }

  findPrevious(query: string): boolean {
    if (!query) return false;
    return this.searchAddon.findPrevious(query, this.searchOptions());
  }

  clearSearch(): void {
    this.searchAddon.clearDecorations();
  }

  onSearchResults(cb: (state: SearchResultState) => void): () => void {
    this.searchResultListeners.add(cb);
    return () => this.searchResultListeners.delete(cb);
  }

  /* ---------------- 导出 ---------------- */

  serialize(): string {
    return this.serializeAddon.serialize();
  }

  get title(): string {
    return this.currentTitle;
  }
}

async function openExternal(uri: string): Promise<void> {
  try {
    const { openUrl } = await import("@tauri-apps/plugin-opener");
    await openUrl(uri);
  } catch {
    window.open(uri, "_blank", "noopener,noreferrer");
  }
}
