import { describe, expect, it } from "vitest";
import { hasErrors, validateServerDraft } from "./validate";
import { emptyDraft } from "../stores/serverStore";

function filledKeyDraft(patch: Partial<ReturnType<typeof emptyDraft>> = {}) {
  return {
    ...emptyDraft(),
    name: "生产机",
    host: "10.0.0.12",
    port: "22",
    username: "root",
    authType: "privateKey" as const,
    ...patch,
  };
}

describe("SSH 表单必填校验", () => {
  it("上传私钥内容（未填路径）时校验通过，保存可用", () => {
    const errors = validateServerDraft(
      filledKeyDraft({ privateKeyContent: "-----BEGIN OPENSSH PRIVATE KEY-----" }),
    );
    expect(hasErrors(errors)).toBe(false);
  });

  it("私钥路径与内容都未填写时提示私钥必填", () => {
    const errors = validateServerDraft(filledKeyDraft());
    expect(errors.privateKeyPath).toBeTruthy();
    expect(hasErrors(errors)).toBe(true);
  });

  it("密码认证填好密码后校验通过", () => {
    const errors = validateServerDraft(
      filledKeyDraft({ authType: "password", password: "secret123" }),
    );
    expect(hasErrors(errors)).toBe(false);
  });
});
