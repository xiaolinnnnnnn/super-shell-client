/** 模型配置与智能体目录（由本地 Java 服务下发） */

/** 用户模型配置（对应后端 ModelConfigResponseDTO，apiKey 仅回显掩码） */
export interface ModelInfo {
  /** 模型配置 ID（字符串化，便于作为 Select value 与消息上的 model 标记） */
  id: string;
  /** 配置名称（列表与消息角标展示） */
  label: string;
  /** 模型 ID，如 deepseek-chat */
  modelName: string;
  /** API 基础地址 */
  baseUrl: string;
  /** 补全路径，缺省 v1/chat/completions */
  completionsPath?: string;
  /** 推理强度：minimal / low / medium / high */
  reasoningEffort?: string;
  /** 是否已配置密钥 */
  hasApiKey?: boolean;
  /** 掩码后的密钥 */
  apiKeyMasked?: string;
  /** 展示用：从 baseUrl 解析出的站点标识 */
  provider?: string;
  createdAt?: string;
  updatedAt?: string;
}

/** 新增 / 更新 / 测试模型配置入参 */
export interface ModelConfigInput {
  /** 为空表示新增 */
  id?: string;
  name: string;
  baseUrl: string;
  /** 更新时留空表示保留原密钥 */
  apiKey?: string;
  modelName: string;
  completionsPath?: string;
  reasoningEffort?: string;
}

export interface ModelTestResult {
  ok: boolean;
  latencyMs: number;
}

export interface AgentInfo {
  id: string;
  label: string;
  description: string;
  icon: string;
  /** 当前用户绑定的模型配置 ID */
  modelConfigId?: string | null;
  /** 当前用户是否已绑定可用模型 */
  modelReady?: boolean;
}

/** 智能体配置（对应后端 AgentConfigResponseDTO） */
export interface AgentConfigInfo {
  agentId: string;
  name: string;
  description?: string;
  modelConfigId: string | null;
  modelReady: boolean;
}

export interface PromptOptimizeResult {
  optimized: string;
  notes: string[];
}

/** 提示词优化请求：携带当前会话 / 智能体 / 终端上下文（均可选） */
export interface PromptOptimizeInput {
  prompt: string;
  sessionId?: string;
  agentId?: string;
  terminalSessionId?: string;
}
