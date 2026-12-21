import type { ServerDraft, ServerDraftErrors } from "../types/server";

const HOST_PATTERN = /^[a-zA-Z0-9._:-]+$/;

export function validateServerDraft(draft: ServerDraft): ServerDraftErrors {
  const errors: ServerDraftErrors = {};

  if (!draft.name.trim()) {
    errors.name = "请填写连接名称";
  } else if (draft.name.trim().length > 32) {
    errors.name = "名称不能超过 32 个字符";
  }

  const host = draft.host.trim();
  if (!host) {
    errors.host = "请填写主机地址";
  } else if (/\s/.test(host)) {
    errors.host = "主机地址不能包含空格";
  } else if (!HOST_PATTERN.test(host)) {
    errors.host = "只允许字母、数字、点、下划线、冒号与短横线";
  }

  const port = draft.port.trim();
  if (!port) {
    errors.port = "请填写端口";
  } else if (!/^\d+$/.test(port)) {
    errors.port = "端口必须是数字";
  } else {
    const value = Number(port);
    if (value < 1 || value > 65535) errors.port = "端口范围 1–65535";
  }

  if (!draft.username.trim()) {
    errors.username = "请填写用户名";
  }

  /*
   * 编辑已有连接时凭据可以留空：空值会由服务端沿用已加密保存的那份
   * （见 SshConnectionService#updateConnection），所以这里只在「新建」时强制填写。
   */
  const editing = Boolean(draft.id);
  if (draft.authType === "password") {
    if (!draft.password && !(editing && draft.hasStoredPassword)) {
      errors.password = "请填写密码";
    }
  } else if (
    !(draft.privateKeyPath ?? "").trim() &&
    !(draft.privateKeyContent ?? "").trim() &&
    !(editing && draft.hasStoredKey)
  ) {
    /* 两种填法都算：填绝对路径，或点右侧上传按钮把私钥内容读进来 */
    errors.privateKeyPath = "请填写私钥路径，或点右侧按钮上传私钥文件";
  }

  return errors;
}

export function hasErrors(errors: ServerDraftErrors): boolean {
  return Object.keys(errors).length > 0;
}
