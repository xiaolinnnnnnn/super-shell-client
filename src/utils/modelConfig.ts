/** 模型配置表单：校验与展示辅助（纯函数，便于测试） */

export interface ModelDraft {
  name: string;
  baseUrl: string;
  apiKey: string;
  modelName: string;
  completionsPath: string;
  reasoningEffort: string;
}

export type ModelDraftErrors = Partial<Record<keyof ModelDraft, string>>;

export interface ModelDraftValidateOptions {
  /** 编辑已有配置时 API Key 可留空（沿用已保存的密钥） */
  editing: boolean;
  /** 测试连接不校验配置名称（后端测试接口不需要名称） */
  requireName?: boolean;
}

export function validateModelDraft(
  draft: ModelDraft,
  options: ModelDraftValidateOptions,
): ModelDraftErrors {
  const errors: ModelDraftErrors = {};
  const requireName = options.requireName !== false;

  const name = draft.name.trim();
  if (requireName) {
    if (!name) {
      errors.name = "请填写配置名称";
    } else if (name.length > 64) {
      errors.name = "名称不能超过 64 个字符";
    }
  }

  const baseUrl = draft.baseUrl.trim();
  if (!baseUrl) {
    errors.baseUrl = "请填写 API 地址";
  } else {
    try {
      const parsed = new URL(baseUrl);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors.baseUrl = "API 地址需以 http:// 或 https:// 开头";
      }
    } catch {
      errors.baseUrl = "请输入有效的 API 地址，例如 https://api.deepseek.com";
    }
  }

  const apiKey = draft.apiKey.trim();
  if (!options.editing && !apiKey) {
    errors.apiKey = "请填写 API Key";
  }

  if (!draft.modelName.trim()) {
    errors.modelName = "请填写模型 ID";
  }

  return errors;
}

export function hasModelErrors(errors: ModelDraftErrors): boolean {
  return Object.keys(errors).length > 0;
}

/** 从基础地址提取站点标识（用于列表副标题展示） */
export function providerOf(baseUrl: string): string {
  try {
    return new URL(baseUrl).host;
  } catch {
    return (
      baseUrl
        .replace(/^https?:\/\//i, "")
        .replace(/\/.*$/, "") || baseUrl
    );
  }
}
