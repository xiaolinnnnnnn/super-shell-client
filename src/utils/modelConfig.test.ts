import { describe, expect, it } from "vitest";
import {
  hasModelErrors,
  providerOf,
  validateModelDraft,
  type ModelDraft,
} from "./modelConfig";

const validDraft: ModelDraft = {
  name: "DeepSeek",
  baseUrl: "https://api.deepseek.com",
  apiKey: "sk-test-123456",
  modelName: "deepseek-chat",
  completionsPath: "",
  reasoningEffort: "",
};

describe("validateModelDraft", () => {
  it("完整填写时通过校验", () => {
    const errors = validateModelDraft(validDraft, { editing: false });
    expect(hasModelErrors(errors)).toBe(false);
  });

  it("新增时未填写必填项给出对应提示", () => {
    const errors = validateModelDraft(
      { ...validDraft, name: " ", baseUrl: "", apiKey: "", modelName: "" },
      { editing: false },
    );
    expect(errors.name).toBe("请填写配置名称");
    expect(errors.baseUrl).toBe("请填写 API 地址");
    expect(errors.apiKey).toBe("请填写 API Key");
    expect(errors.modelName).toBe("请填写模型 ID");
  });

  it("编辑时 API Key 可留空（沿用已保存的密钥）", () => {
    const errors = validateModelDraft(
      { ...validDraft, apiKey: "" },
      { editing: true },
    );
    expect(errors.apiKey).toBeUndefined();
    expect(hasModelErrors(errors)).toBe(false);
  });

  it("API 地址需为合法的 http(s) 地址", () => {
    expect(
      validateModelDraft({ ...validDraft, baseUrl: "api.deepseek.com" }, { editing: false })
        .baseUrl,
    ).toBe("请输入有效的 API 地址，例如 https://api.deepseek.com");
    expect(
      validateModelDraft({ ...validDraft, baseUrl: "ftp://example.com" }, { editing: false })
        .baseUrl,
    ).toContain("http://");
    expect(
      validateModelDraft({ ...validDraft, baseUrl: "https://api.example.com/v1" }, { editing: false })
        .baseUrl,
    ).toBeUndefined();
  });

  it("测试连接不要求配置名称", () => {
    const errors = validateModelDraft(
      { ...validDraft, name: "" },
      { editing: false, requireName: false },
    );
    expect(errors.name).toBeUndefined();
  });

  it("名称过长时给出提示", () => {
    const errors = validateModelDraft(
      { ...validDraft, name: "x".repeat(65) },
      { editing: false },
    );
    expect(errors.name).toBe("名称不能超过 64 个字符");
  });
});

describe("providerOf", () => {
  it("从基础地址解析站点标识", () => {
    expect(providerOf("https://api.deepseek.com/v1/")).toBe("api.deepseek.com");
    expect(providerOf("http://127.0.0.1:11434")).toBe("127.0.0.1:11434");
    expect(providerOf("not a url/")).toBe("not a url");
  });
});
