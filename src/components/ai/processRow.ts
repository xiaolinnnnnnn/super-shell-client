/**
 * 执行过程行的「纯函数」映射：工具轨迹 → 一行披露行要显示的文字。
 *
 * <p>抽出来是为了两件事：
 * <ol>
 *   <li>后端契约变了（比如以前压根没下发 toolArgs）时，这里能用单测直接卡住；</li>
 *   <li>行的语义固定为「左侧类别 → 右侧具体对象」：
 *       执行命令→具体命令、子智能体→具体子智能体名、工具调用→具体工具名。</li>
 * </ol>
 */
import type { ToolCallTrace } from "../../types/chat";

/** 子智能体 / 派发工具 → 面向用户的名字（未知名字原样显示） */
export const AGENT_LABEL: Record<string, string> = {
  sshOperator: "命令执行子智能体",
  sshDiagnosisAgent: "诊断子智能体",
  sshChangeAgent: "变更子智能体",
  DynamicTaskPlanner: "任务规划子智能体",
  planAndDispatchSubAgents: "规划并派发子智能体",
  batchSubAgentDispatch: "批量派发子智能体",
};

export function agentLabel(name: string): string {
  return AGENT_LABEL[name] ?? name;
}

export type ToolKind = "command" | "agent" | "tool";

/** 工具类别：决定左侧标题（执行命令 / 子智能体 / 工具调用） */
export function toolKind(name: string): ToolKind {
  if (name === "executeCommand") return "command";
  return /agent|dispatch/i.test(name) ? "agent" : "tool";
}

export const KIND_TITLE: Record<ToolKind, string> = {
  command: "执行命令",
  agent: "子智能体",
  tool: "工具调用",
};

/** 第一行非空文本 */
export function firstLine(text: string | undefined): string {
  if (!text) return "";
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (trimmed) return trimmed;
  }
  return "";
}

/**
 * 从 Java `Map.toString()` 形态里取字段：`{command=ls -la, timeout=5}`。
 *
 * <p>为什么需要它：子 Agent 的工具事件是经 `ToolEventBus` 转发的，那里曾用
 * `String.valueOf(map)` 拼参数，产出的是 `{command=ls -la}` 这种**非 JSON** 文本；
 * `JSON.parse` 直接抛错，右侧小字就空了。真正的修法在后端（改成 Jackson 序列化），
 * 这里再做一层兜底，保证老后端 / 其它未覆盖路径也不会白屏。
 *
 * <p>值里可能含空格、逗号甚至 `|`（shell 命令），所以只把「, 标识符=」或结尾 `}`
 * 当作边界，且取第一个命中。
 */
function fieldOfJavaMap(raw: string, key: string): string | null {
  const pattern = new RegExp(
    `(?:^|[{,]\\s*)${key}=([\\s\\S]*?)(?:,\\s*[A-Za-z_][\\w.-]*=|\\s*}$)`,
  );
  const matched = pattern.exec(raw.trim());
  const value = matched?.[1]?.trim();
  return value ? value : null;
}

/**
 * 从 ADK 原始参数里取某个字段（严格按 key 取，不做兜底）。
 *
 * <p>参数通常是 `Map<String,Object>` 经 Jackson 序列化的 JSON 串，
 * 形如 `{"command":"ss -lntp"}` / `{"request":"排查 8080"}`；
 * 也兼容 `{command=ss -lntp}` 这种 Java toString 形态。
 * 让调用方自己按语义挑键，避免"取 request 却拿到 command"的错位。
 */
export function fieldOf(raw: string | undefined, key: string): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const value = parsed[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    /* JSON 解析成功但没有这个键：可能是别的工具参数，继续用兜底解析 */
  } catch {
    /* 不是 JSON，走 Java Map 形态 */
  }
  return fieldOfJavaMap(raw, key);
}

/** 兼容旧调用名 */
export const pickField = fieldOf;

export interface ProcessRowView {
  kind: ToolKind;
  /** 左侧类别标题 */
  title: string;
  /** 右侧小字：具体命令 / 子智能体名 / 工具名 */
  summary: string;
  /** 展开区的字段名 */
  argumentLabel: string;
  /** 展开区的正文（命令 / 任务 / 缩进 JSON） */
  body: string | null;
}

/** 工具轨迹 → 披露行视图模型 */
export function summarizeTool(tool: ToolCallTrace): ProcessRowView {
  const kind = toolKind(tool.name);
  const raw = tool.args?.trim() ?? "";
  const command = fieldOf(raw, "command") ?? fieldOf(raw, "cmd");
  const task =
    fieldOf(raw, "request") ?? fieldOf(raw, "task") ?? fieldOf(raw, "query");

  let summary: string;
  if (kind === "agent") {
    summary = agentLabel(tool.name);
  } else if (kind === "command") {
    /* 没有参数时宁可留空，也不拿命令输出冒充命令 */
    summary = command ? firstLine(command) : "";
  } else {
    summary = tool.name;
  }

  let body: string | null = null;
  if (command) body = command;
  else if (task) body = task;
  else if (raw) {
    try {
      body = JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      body = raw;
    }
  }

  return {
    kind,
    title: KIND_TITLE[kind],
    summary,
    argumentLabel: command ? "命令" : task ? "任务" : "参数",
    body,
  };
}

/** 工具图标：命令类给终端，派发类给组织架构，其余给工具 */
export function toolIcon(name: string): string {
  const kind = toolKind(name);
  return kind === "command" ? "terminal" : kind === "agent" ? "organization" : "tools";
}
