import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();

  get length(): number {
    return this.map.size;
  }

  clear(): void {
    this.map.clear();
  }

  getItem(key: string): string | null {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }

  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }

  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
}

function installBrowserEnv(): MemoryStorage {
  const localStorage = new MemoryStorage();
  vi.stubGlobal("window", { localStorage });
  return localStorage;
}

describe("双级缓存接入", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("localStorage 丢失时用内存中的副本回填（data 目录读取结果的兜底）", async () => {
    const storage = installBrowserEnv();
    const cache = await import("./dualCache");
    cache.writeRaw("xl.test.v1", '{"ok":true}');
    expect(storage.getItem("xl.test.v1")).toBe('{"ok":true}');

    storage.removeItem("xl.test.v1");
    expect(cache.readRaw("xl.test.v1")).toBe('{"ok":true}');
    expect(storage.getItem("xl.test.v1")).toBe('{"ok":true}');
  });

  it("uiStore 的外观与设置通过双级存储写入 localStorage", async () => {
    const storage = installBrowserEnv();
    const { useUiStore } = await import("../stores/uiStore");
    useUiStore.getState().setTheme("light-modern");
    useUiStore.getState().updateSettings({ autoReconnect: true, terminalFontSize: 16 });

    const raw = storage.getItem("xl.ui.v1");
    expect(raw).toBeTruthy();
    const saved = JSON.parse(raw as string) as {
      state: { theme: string; settings: { autoReconnect: boolean; terminalFontSize: number } };
    };
    expect(saved.state.theme).toBe("light-modern");
    expect(saved.state.settings.autoReconnect).toBe(true);
    expect(saved.state.settings.terminalFontSize).toBe(16);
  });

  it("权限模式与自定义规则写入双级存储", async () => {
    const storage = installBrowserEnv();
    const { useApprovalStore } = await import("../stores/approvalStore");
    const rule = { id: "rule-test", match: "prefix" as const, pattern: "ls", action: "allow" as const };
    useApprovalStore.getState().setMode("custom");
    useApprovalStore.getState().setRules([rule]);

    const raw = storage.getItem("xl.approval.v1");
    expect(raw).toBeTruthy();
    const saved = JSON.parse(raw as string) as {
      state: { mode: string; rules: typeof rule[] };
    };
    expect(saved.state.mode).toBe("custom");
    expect(saved.state.rules).toEqual([rule]);
  });

  it("AI 未发送草稿写入双级存储并可在重载后恢复", async () => {
    const storage = installBrowserEnv();
    const first = await import("../stores/chatStore");
    first.useChatStore.getState().setDraft("帮我检查 nginx 为什么 502");
    const raw = storage.getItem("xl.chat.draft.v1");
    expect(raw).toBeTruthy();
    expect((JSON.parse(raw as string) as { draft: string }).draft).toBe(
      "帮我检查 nginx 为什么 502",
    );

    vi.resetModules();
    const second = await import("../stores/chatStore");
    second.restoreChatDraft();
    expect(second.useChatStore.getState().draft).toBe("帮我检查 nginx 为什么 502");
  });
});
