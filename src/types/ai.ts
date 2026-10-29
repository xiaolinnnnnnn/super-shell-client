/** 模型与智能体目录（一期为前端常量，未来由 Java 服务下发） */

export interface ModelInfo {
  id: string;
  label: string;
  provider: string;
  contextK: number;
  badge?: string;
}

export interface AgentInfo {
  id: string;
  label: string;
  description: string;
  icon: string;
}

export interface PromptOptimizeResult {
  optimized: string;
  notes: string[];
}
