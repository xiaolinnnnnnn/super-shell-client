import { describe, expect, it } from "vitest";
import type { UpdateRuntimeStatus } from "../types/update";
import {
  isUpdateBusy,
  mergeRuntimeStatus,
  shouldShowMandatoryModal,
  shouldShowUpdateBanner,
  useUpdateStore,
} from "./updateStore";

function rawStatus(overrides: Partial<UpdateRuntimeStatus> = {}): UpdateRuntimeStatus {
  return {
    currentVersion: "0.1.0",
    supported: true,
    latestVersion: "0.2.0",
    available: true,
    mandatory: false,
    minSupportedVersion: null,
    publishedAt: "2026-12-21T17:00:00+08:00",
    notes: ["修复自动更新"],
    fileName: "superShell_0.2.0_x64-setup.exe",
    downloadUrl: "https://term.xiaolin.help/updates/superShell_0.2.0_x64-setup.exe",
    size: 1024,
    sha256: "a".repeat(64),
    phase: "available",
    progress: 0,
    message: "发现新版本 0.2.0",
    error: null,
    checkedAt: 1000,
    changelog: [
      {
        version: "0.2.0",
        publishedAt: "2026-12-21T17:00:00+08:00",
        mandatory: false,
        notes: ["修复自动更新"],
      },
    ],
    ...overrides,
  };
}

describe("更新状态与界面门禁", () => {
  it("常规更新仅在可用且非强制时显示标题栏横幅", () => {
    const regular = { supported: true, available: true, mandatory: false };
    expect(shouldShowUpdateBanner(regular)).toBe(true);
    expect(shouldShowUpdateBanner({ ...regular, mandatory: true })).toBe(false);
    expect(shouldShowUpdateBanner({ ...regular, supported: false })).toBe(false);
    expect(shouldShowUpdateBanner({ ...regular, available: false })).toBe(false);
  });

  it("重大改动仅在可用且强制时显示模态弹窗", () => {
    const forced = { supported: true, available: true, mandatory: true };
    expect(shouldShowMandatoryModal(forced)).toBe(true);
    expect(shouldShowMandatoryModal({ ...forced, mandatory: false })).toBe(false);
    expect(shouldShowMandatoryModal({ ...forced, available: false })).toBe(false);
    expect(shouldShowMandatoryModal({ ...forced, supported: false })).toBe(false);
  });

  it("下载、校验、安装阶段视为忙碌并阻断重复点击", () => {
    expect(isUpdateBusy("downloading")).toBe(true);
    expect(isUpdateBusy("verifying")).toBe(true);
    expect(isUpdateBusy("installing")).toBe(true);
    expect(isUpdateBusy("available")).toBe(false);
    expect(isUpdateBusy("error")).toBe(false);
  });

  it("运行时状态合并会裁剪进度、限制强制标记并保留历史日志", () => {
    const previous = {
      ...useUpdateStore.getState(),
      changelog: [
        { version: "0.1.0", publishedAt: null, mandatory: false, notes: ["初始版本"] },
      ],
    };
    const merged = mergeRuntimeStatus(
      previous,
      rawStatus({
        phase: "downloading",
        progress: 142,
        mandatory: false,
        changelog: [],
      }),
    );
    expect(merged.phase).toBe("downloading");
    expect(merged.progress).toBe(100);
    expect(merged.mandatory).toBe(false);
    expect(merged.changelog).toEqual(previous.changelog);
  });

  it("不可用状态不会保留强制更新标记", () => {
    const previous = useUpdateStore.getState();
    const merged = mergeRuntimeStatus(
      previous,
      rawStatus({ available: false, mandatory: true, phase: "up-to-date" }),
    );
    expect(merged.available).toBe(false);
    expect(merged.mandatory).toBe(false);
    expect(merged.phase).toBe("up-to-date");
  });

  it("应用运行时状态后可保存版本与更新日志缓存", () => {
    useUpdateStore.getState().applyRuntimeStatus(rawStatus());
    const state = useUpdateStore.getState();
    expect(state.currentVersion).toBe("0.1.0");
    expect(state.latestVersion).toBe("0.2.0");
    expect(state.available).toBe(true);
    expect(state.changelog[0]?.version).toBe("0.2.0");
  });
});
