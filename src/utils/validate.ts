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

  if (draft.authType === "password") {
    if (!draft.password) errors.password = "请填写密码";
  } else if (!(draft.privateKeyPath ?? "").trim()) {
    errors.privateKeyPath = "请填写私钥文件路径";
  }

  return errors;
}

export function hasErrors(errors: ServerDraftErrors): boolean {
  return Object.keys(errors).length > 0;
}
