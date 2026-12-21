import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  me: vi.fn(),
  login: vi.fn(),
  register: vi.fn(),
  bindAccount: vi.fn(),
  changePassword: vi.fn(),
  logout: vi.fn(),
}));

vi.mock("../services/api/http/auth", () => mocks);

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.has(key) ? (this.map.get(key) as string) : null;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, String(value));
  }
}

describe("登录态恢复进度", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.resetModules();
    mocks.me.mockReset();
    vi.stubGlobal("window", { localStorage: new MemoryStorage() });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("恢复登录态期间进度持续推进，阶段文字随等待时长变化且不会停在 100%", async () => {
    let resolveMe!: (user: {
      userId: string;
      username: string;
      nickname: string;
    }) => void;
    mocks.me.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveMe = resolve;
        }),
    );

    const { useAuthStore } = await import("./authStore");
    const { useSessionRestoreStore } = await import("./sessionRestoreStore");
    useAuthStore.setState({ token: "token-1", user: null, status: "checking" });

    const pending = useAuthStore.getState().restore();
    expect(useSessionRestoreStore.getState().message).toBe("正在验证登录状态…");
    const start = useSessionRestoreStore.getState().progress;
    expect(start).toBeLessThan(50);

    await vi.advanceTimersByTimeAsync(2_600);
    const mid = useSessionRestoreStore.getState();
    expect(mid.progress).toBeGreaterThan(start);
    expect(mid.progress).toBeLessThan(99);
    expect(mid.message).toBe("正在校验登录凭据…");

    await vi.advanceTimersByTimeAsync(4_000);
    const later = useSessionRestoreStore.getState();
    expect(later.progress).toBeGreaterThan(mid.progress);
    expect(later.progress).toBeLessThan(99);
    expect(later.message).toBe("正在等待本地服务返回登录状态…");

    resolveMe({ userId: "u1", username: "xiaolin", nickname: "小林" });
    await pending;
    expect(useAuthStore.getState().status).toBe("authed");
    expect(useSessionRestoreStore.getState().progress).toBe(100);
    expect(useSessionRestoreStore.getState().message).toBe("正在进入工作台…");
  });
});
