import { describe, expect, it } from "vitest";
import { friendlyHttpStatus, userFacingMessage } from "./userMessage";

describe("userFacingMessage", () => {
  it("保留业务化的中文提示", () => {
    expect(userFacingMessage("认证失败：用户名或密码不正确", "请稍后重试")).toBe(
      "认证失败：用户名或密码不正确",
    );
  });

  it("泄露内部 ID 或原始异常的文案退回兜底", () => {
    expect(
      userFacingMessage("连接失败: SSH会话不可用 connectionId=abc123", "连接失败，请重试"),
    ).toBe("连接失败，请重试");
    expect(
      userFacingMessage("ADK Runner error: Session not found: x", "本轮回复失败"),
    ).toBe("本轮回复失败");
    expect(
      userFacingMessage("java.lang.IllegalStateException: boom", "操作失败"),
    ).toBe("操作失败");
  });

  it("空值退回兜底", () => {
    expect(userFacingMessage(undefined, "请稍后重试")).toBe("请稍后重试");
    expect(userFacingMessage("   ", "请稍后重试")).toBe("请稍后重试");
  });
});

describe("friendlyHttpStatus", () => {
  it("按状态类别给出中文说明", () => {
    expect(friendlyHttpStatus(403)).toBe("没有权限执行此操作");
    expect(friendlyHttpStatus(404)).toBe("服务暂时不可用，请稍后重试");
    expect(friendlyHttpStatus(502)).toBe("服务暂时不可用，请稍后重试");
    expect(friendlyHttpStatus(400)).toBe("请求失败，请稍后重试");
  });
});
