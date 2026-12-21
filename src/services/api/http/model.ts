/**
 * 模型配置与智能体绑定 API（对齐后端 ModelConfigController / AgentConfigController）
 *
 * - GET  /api/v1/model/list              → 当前用户模型配置列表（apiKey 掩码）
 * - POST /api/v1/model/save              → 新增 / 更新模型配置
 * - POST /api/v1/model/delete?id=        → 删除模型配置
 * - POST /api/v1/model/reveal?id=        → 查看明文密钥（编辑回显）
 * - POST /api/v1/model/test              → 连通性测试
 * - GET  /api/v1/agent/config?agentId=   → 智能体配置（含模型就绪状态）
 * - POST /api/v1/agent/model             → 切换智能体绑定的模型
 */
import type {
  AgentConfigInfo,
  ModelConfigInput,
  ModelInfo,
  ModelTestResult,
} from "../../../types/ai";
import { userFacingMessage } from "../../../utils/userMessage";
import { providerOf } from "../../../utils/modelConfig";
import { HttpError, isSuccess, rawRequest } from "./client";

const BASE = "/api/v1/model";
const AGENT_BASE = "/api/v1/agent";

interface ModelConfigDTO {
  id: number | string;
  name: string;
  baseUrl: string;
  modelName: string;
  completionsPath?: string | null;
  reasoningEffort?: string | null;
  hasApiKey?: boolean;
  apiKeyMasked?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

interface AgentConfigDTO {
  agentId: string;
  name?: string;
  description?: string | null;
  modelConfigId?: number | string | null;
  modelReady?: boolean;
}

function toModelInfo(dto: ModelConfigDTO): ModelInfo {
  return {
    id: String(dto.id),
    label: dto.name,
    modelName: dto.modelName,
    baseUrl: dto.baseUrl,
    completionsPath: dto.completionsPath ?? undefined,
    reasoningEffort: dto.reasoningEffort ?? undefined,
    hasApiKey: Boolean(dto.hasApiKey),
    apiKeyMasked: dto.apiKeyMasked ?? undefined,
    provider: providerOf(dto.baseUrl),
    createdAt: dto.createdAt ?? undefined,
    updatedAt: dto.updatedAt ?? undefined,
  };
}

function toAgentConfigInfo(dto: AgentConfigDTO): AgentConfigInfo {
  return {
    agentId: dto.agentId,
    name: dto.name ?? "",
    description: dto.description ?? undefined,
    modelConfigId:
      dto.modelConfigId === null || dto.modelConfigId === undefined
        ? null
        : String(dto.modelConfigId),
    modelReady: Boolean(dto.modelReady),
  };
}

async function call<T>(
  method: "GET" | "POST",
  path: string,
  body: unknown,
  params: Record<string, string | number | undefined> | undefined,
  fallback: string,
): Promise<T> {
  const response = await rawRequest<T>(method, path, body, params);
  if (!isSuccess(response.code)) {
    throw new HttpError(response.code, userFacingMessage(response.info, fallback));
  }
  return response.data as T;
}

export async function listModelConfigs(): Promise<ModelInfo[]> {
  const list = await call<ModelConfigDTO[]>("GET", `${BASE}/list`, undefined, undefined, "查询模型列表失败");
  return (list ?? []).map(toModelInfo);
}

export async function saveModelConfig(input: ModelConfigInput): Promise<ModelInfo> {
  const payload = {
    id: input.id ? Number(input.id) : undefined,
    name: input.name,
    baseUrl: input.baseUrl,
    /* 编辑时留空：后端沿用已保存的密钥 */
    apiKey: input.apiKey || undefined,
    modelName: input.modelName,
    completionsPath: input.completionsPath || undefined,
    reasoningEffort: input.reasoningEffort || undefined,
  };
  const saved = await call<ModelConfigDTO>(
    "POST",
    `${BASE}/save`,
    payload,
    undefined,
    "保存模型配置失败，请稍后重试",
  );
  return toModelInfo(saved);
}

export async function deleteModelConfig(id: string): Promise<void> {
  await call<void>("POST", `${BASE}/delete`, undefined, { id }, "删除模型配置失败，请稍后重试");
}

export async function revealModelApiKey(id: string): Promise<string> {
  const key = await call<string | null>(
    "POST",
    `${BASE}/reveal`,
    undefined,
    { id },
    "查看密钥失败，请稍后重试",
  );
  return key ?? "";
}

export async function testModelConfig(input: ModelConfigInput): Promise<ModelTestResult> {
  const started = performance.now();
  const payload = {
    id: input.id ? Number(input.id) : undefined,
    name: input.name,
    baseUrl: input.baseUrl,
    apiKey: input.apiKey || undefined,
    modelName: input.modelName,
    completionsPath: input.completionsPath || undefined,
    reasoningEffort: input.reasoningEffort || undefined,
  };
  await call<string>(
    "POST",
    `${BASE}/test`,
    payload,
    undefined,
    "模型连接测试失败，请检查接口地址、密钥与模型名称是否正确",
  );
  return { ok: true, latencyMs: Math.round(performance.now() - started) };
}

export async function getAgentConfig(agentId?: string): Promise<AgentConfigInfo> {
  const dto = await call<AgentConfigDTO>(
    "GET",
    `${AGENT_BASE}/config`,
    undefined,
    { agentId },
    "查询智能体配置失败，请稍后重试",
  );
  return toAgentConfigInfo(dto);
}

export async function bindAgentModel(
  agentId: string,
  modelConfigId: string,
): Promise<AgentConfigInfo> {
  const dto = await call<AgentConfigDTO>(
    "POST",
    `${AGENT_BASE}/model`,
    { agentId, modelConfigId: Number(modelConfigId) },
    undefined,
    "切换模型失败，请稍后重试",
  );
  return toAgentConfigInfo(dto);
}
