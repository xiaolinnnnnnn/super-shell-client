import { beforeEach, describe, expect, it } from "vitest";
import { emptyDraft, useServerStore } from "./serverStore";

function baseDraft() {
  return {
    ...emptyDraft(),
    name: "生产机",
    host: "10.0.0.12",
    port: "22",
    username: "root",
  };
}

describe("ServerStore 草稿错误联动", () => {
  beforeEach(() => {
    useServerStore.setState({
      draft: baseDraft(),
      draftErrors: {},
      servers: [],
      saving: false,
      testing: false,
      probe: null,
    });
  });

  it("上传私钥内容后清除残留的私钥路径错误", () => {
    useServerStore.setState({
      draft: { ...baseDraft(), authType: "privateKey" },
      draftErrors: { privateKeyPath: "请填写私钥路径，或点右侧按钮上传私钥文件" },
    });

    useServerStore.getState().updateDraft({
      privateKeyContent: "-----BEGIN OPENSSH PRIVATE KEY-----",
      privateKeyFileName: "id_ed25519",
    });

    expect(useServerStore.getState().draftErrors.privateKeyPath).toBeUndefined();
    expect(useServerStore.getState().draft.privateKeyContent).toContain("PRIVATE KEY");
  });

  it("切换认证方式后清除另一种认证方式残留的错误", () => {
    useServerStore.setState({
      draft: { ...baseDraft(), authType: "password" },
      draftErrors: { password: "请填写密码" },
    });

    useServerStore.getState().updateDraft({
      authType: "privateKey",
      privateKeyPath: "~/.ssh/id_ed25519",
    });

    expect(useServerStore.getState().draftErrors.password).toBeUndefined();
  });

  it("与本次修改无关且仍不合法的字段错误继续保留", () => {
    useServerStore.setState({
      draft: { ...baseDraft(), host: "", authType: "privateKey" },
      draftErrors: { host: "请填写主机地址", privateKeyPath: "请填写私钥路径" },
    });

    useServerStore.getState().updateDraft({
      privateKeyContent: "-----BEGIN OPENSSH PRIVATE KEY-----",
    });

    expect(useServerStore.getState().draftErrors.host).toBe("请填写主机地址");
    expect(useServerStore.getState().draftErrors.privateKeyPath).toBeUndefined();
  });
});
