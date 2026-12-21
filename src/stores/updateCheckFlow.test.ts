import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { UpdateRuntimeStatus } from "../types/update";

const invokeMock = vi.hoisted(() => vi.fn());
const listenMock = vi.hoisted(() => vi.fn(async () => () => undefined));

vi.mock("@tauri-apps/api/core", () => ({ invoke: invokeMock }));
vi.mock("@tauri-apps/api/event", () => ({ listen: listenMock }));
vi.mock("../utils/tauriWindow", () => ({ isTauri: true }));

import { useToastStore } from "./toastStore";
import { useUiStore } from "./uiStore";
import { useUpdateStore } from "./updateStore";

function rawStatus(overrides: Partial<UpdateRuntimeStatus> = {}): UpdateRuntimeStatus {
  return {
    currentVersion: "0.1.0",
    supported: true,
    latestVersion: "0.1.0",
    available: false,
    mandatory: false,
    minSupportedVersion: null,
    publishedAt: "2026-12-21T13:30:00.000Z",
    notes: ["第一次发布"],
    fileName: "superShell_0.1.0_x64-setup.exe",
    downloadUrl: "https://term.xiaolin.help/updates/superShell_0.1.0_x64-setup.exe",
    size: 1024,
    sha256: "a".repeat(64),
    phase: "up-to-date",
    progress: 0,
    message: "当前已是最新版本",
    error: null,
    checkedAt: 1000,
    changelog: [
      {
        version: "0.1.0",
        publishedAt: "2026-12-21T13:30:00.000Z",
        mandatory: false,
        notes: ["第一次发布"],
      },
    ],
    ...overrides,
  };
}

describe("手动检查更新交互", () => {
  beforeEach(() => {
    invokeMock.mockReset();
    listenMock.mockClear();
    useToastStore.setState({ toasts: [] });
    useUiStore.setState({ confirm: null });
    useUpdateStore.setState({
      currentVersion: "0.1.0",
      supported: true,
      latestVersion: null,
      available: false,
      mandatory: false,
      notes: [],
      phase: "idle",
      progress: 0,
      message: "",
      error: null,
      check: useUpdateStore.getState().check,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    useToastStore.setState({ toasts: [] });
    useUiStore.setState({ confirm: null });
  });

  it("发现常规新版本时弹出确认框，取消不会启动安装，确定才启动更新", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "check_for_update") {
        return rawStatus({
          available: true,
          latestVersion: "0.2.0",
          phase: "available",
          notes: ["新增功能"],
          message: "发现新版本 0.2.0",
        });
      }
      if (command === "start_update_install") {
        return rawStatus({
          available: true,
          latestVersion: "0.2.0",
          phase: "downloading",
          progress: 1,
          message: "正在下载更新 1%",
        });
      }
      return undefined;
    });

    const available = await useUpdateStore.getState().check({ manual: true });
    expect(available).toBe(true);

    const confirm = useUiStore.getState().confirm;
    expect(confirm?.title).toBe("存在新版本，是否更新");
    expect(confirm?.cancelLabel).toBe("取消");
    expect(confirm?.confirmLabel).toBe("确定");
    expect(confirm?.message).toContain("0.1.0");
    expect(confirm?.message).toContain("0.2.0");
    expect(
      invokeMock.mock.calls.some(([command]) => command === "start_update_install"),
    ).toBe(false);

    useUiStore.getState().resolveConfirm(false);
    expect(useUiStore.getState().confirm).toBeNull();
    expect(
      invokeMock.mock.calls.some(([command]) => command === "start_update_install"),
    ).toBe(false);

    await useUpdateStore.getState().check({ manual: true });
    useUiStore.getState().resolveConfirm(true);
    await vi.waitFor(() => {
      expect(invokeMock).toHaveBeenCalledWith("start_update_install");
    });
    expect(useUpdateStore.getState().phase).toBe("downloading");
  });

  it("没有新版本时在右下角提示当前为最新版本，不弹确认框", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "check_for_update") return rawStatus();
      return undefined;
    });

    const available = await useUpdateStore.getState().check({ manual: true });
    expect(available).toBe(false);
    expect(useUiStore.getState().confirm).toBeNull();
    expect(useToastStore.getState().toasts.map((item) => item.title)).toContain(
      "当前为最新版本",
    );
  });

  it("重大改动更新由强制弹窗接管，不叠加普通确认框", async () => {
    invokeMock.mockImplementation(async (command: string) => {
      if (command === "check_for_update") {
        return rawStatus({
          available: true,
          mandatory: true,
          latestVersion: "0.3.0",
          phase: "available",
          notes: ["重大改动"],
        });
      }
      return undefined;
    });

    await useUpdateStore.getState().check({ manual: true });
    expect(useUiStore.getState().confirm).toBeNull();
    expect(useUpdateStore.getState().mandatory).toBe(true);
  });
});
