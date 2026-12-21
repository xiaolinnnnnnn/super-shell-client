import { describe, expect, it } from "vitest";
import { confirmFullAccess, usePermissionPrompt } from "./permissionPrompt";

describe("confirmFullAccess", () => {
  it("打开确认弹窗，确认后返回 true 并关闭", async () => {
    const pending = confirmFullAccess();
    expect(usePermissionPrompt.getState().open).toBe(true);

    usePermissionPrompt.getState().settle(true);
    await expect(pending).resolves.toBe(true);
    expect(usePermissionPrompt.getState().open).toBe(false);
  });

  it("取消后返回 false", async () => {
    const pending = confirmFullAccess();
    usePermissionPrompt.getState().settle(false);
    await expect(pending).resolves.toBe(false);
    expect(usePermissionPrompt.getState().open).toBe(false);
  });

  it("重复请求会先以 false 收口上一次挂起的确认", async () => {
    const first = confirmFullAccess();
    const second = confirmFullAccess();
    await expect(first).resolves.toBe(false);

    usePermissionPrompt.getState().settle(true);
    await expect(second).resolves.toBe(true);
  });
});
