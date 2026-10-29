import type { AgentInfo, ModelInfo } from "../../types/ai";
import type { ApprovalRequest } from "../../types/approval";
import type { ChatMessage, ChatSession } from "../../types/chat";
import type { ServerProfile } from "../../types/server";

/** 固定时间基准，避免每次渲染相对时间漂移 */
const BASE = new Date("2026-10-28T09:20:00+08:00").getTime();
const iso = (minutesAgo: number) =>
  new Date(BASE - minutesAgo * 60_000).toISOString();

const profile = (
  id: string,
  name: string,
  host: string,
  port: number,
  username: string,
  authType: ServerProfile["authType"],
  group: ServerProfile["group"],
  color: string,
  note?: string,
): ServerProfile => ({
  id,
  name,
  host,
  port,
  username,
  authType,
  group,
  color,
  note,
  password: authType === "password" ? "demo-password" : undefined,
  privateKeyPath:
    authType === "privateKey" ? "C:\\Users\\20235\\.ssh\\id_ed25519" : undefined,
  createdAt: iso(60 * 24 * 20),
  updatedAt: iso(60 * 6),
});

export const SEED_SERVERS: ServerProfile[] = [
  profile(
    "srv-prod-web-01",
    "prod-web-01",
    "10.10.12.31",
    22,
    "root",
    "password",
    "生产",
    "#f85149",
    "Nginx 网关，改动前先在预发验证",
  ),
  profile(
    "srv-prod-db-01",
    "prod-db-01",
    "10.10.12.45",
    22,
    "dba",
    "privateKey",
    "生产",
    "#f85149",
    "主库，禁止直连执行 DDL",
  ),
  profile(
    "srv-staging-api",
    "staging-api",
    "172.16.8.9",
    2222,
    "deploy",
    "password",
    "预发",
    "#cca700",
  ),
  profile(
    "srv-dev-sandbox",
    "dev-sandbox",
    "192.168.31.77",
    22,
    "dev",
    "privateKey",
    "开发",
    "#2ea043",
    "本地虚拟机，随便折腾",
  ),
  profile(
    "srv-prod-cache-02",
    "prod-cache-02",
    "10.10.12.58",
    22,
    "ops",
    "password",
    "生产",
    "#0078d4",
    "Redis 集群节点",
  ),
  profile(
    "srv-gw-node-07",
    "gw-node-07-internal-example-corp",
    "gw-node-07.internal.example.corp",
    22,
    "platform",
    "privateKey",
    "未分组",
    "#11a8cd",
    "超长名称用于验证截断",
  ),
];

/** 这台在测试连接/连接时固定失败，用于验收错误态 */
export const FAILING_SERVER_ID = "srv-prod-cache-02";

export const MODELS: ModelInfo[] = [
  {
    id: "xl-1",
    label: "XL-1",
    provider: "XLSSH",
    contextK: 128,
    badge: "推荐",
  },
  { id: "deepseek-v3", label: "DeepSeek V3", provider: "DeepSeek", contextK: 64 },
  { id: "gpt-4.1-mini", label: "GPT-4.1 mini", provider: "OpenAI", contextK: 128 },
  {
    id: "qwen2.5-coder",
    label: "qwen2.5-coder:14b",
    provider: "本地 Ollama",
    contextK: 32,
    badge: "本地",
  },
];

export const AGENTS: AgentInfo[] = [
  {
    id: "ops",
    label: "通用运维",
    description: "排查问题、解释输出、给出下一步命令",
    icon: "terminal",
  },
  {
    id: "log",
    label: "日志诊断",
    description: "聚焦报错与异常堆栈，给出根因假设",
    icon: "output",
  },
  {
    id: "audit",
    label: "安全巡检",
    description: "检查开放端口、权限与敏感配置",
    icon: "shield",
  },
  {
    id: "author",
    label: "命令生成",
    description: "只产出可直接粘贴的命令，少解释",
    icon: "code",
  },
];

const message = (
  id: string,
  sessionId: string,
  role: ChatMessage["role"],
  content: string,
  minutesAgo: number,
  extra: Partial<ChatMessage> = {},
): ChatMessage => ({
  id,
  sessionId,
  role,
  content,
  status: "done",
  createdAt: iso(minutesAgo),
  model: role === "assistant" ? "XL-1" : undefined,
  agentId: role === "assistant" ? "ops" : undefined,
  ...extra,
});

const session = (
  id: string,
  title: string,
  minutesAgo: number,
  serverId: string | undefined,
  messages: ChatMessage[],
  pinned = false,
): ChatSession => ({
  id,
  title,
  serverId,
  createdAt: iso(minutesAgo + 12),
  updatedAt: iso(minutesAgo),
  messageCount: messages.length,
  pinned,
});

const S1 = "sess-nginx-502";
const S2 = "sess-redis-mem";
const S3 = "sess-disk-full";
const S4 = "sess-empty";
const S5 = "sess-long";

const s1Messages: ChatMessage[] = [
  message(
    "m-s1-1",
    S1,
    "user",
    "prod-web-01 上 Nginx 一直返回 502，帮我看看怎么排查",
    48,
  ),
  message(
    "m-s1-2",
    S1,
    "assistant",
    [
      "先确认 502 是网关自己抛的还是上游断了。按这个顺序查：",
      "",
      "1. 看 Nginx 错误日志里 `connect() failed` 还是 `upstream prematurely closed`",
      "2. 看上游进程是否还在监听",
      "3. 确认 upstream 配置指向的端口和你实际监听的端口一致",
      "",
      "```bash",
      "tail -n 50 /var/log/nginx/error.log",
      "ss -lntp | grep 8080",
      "```",
      "",
      "把两段输出贴给我，我判断是上游挂了还是连接池被打满。",
    ].join("\n"),
    47,
  ),
  message(
    "m-s1-3",
    S1,
    "user",
    "```\n2026/10/28 09:12:44 [error] 812#812: *1932 connect() failed (111: Connection refused) while connecting to upstream\n```",
    45,
  ),
  message(
    "m-s1-4",
    S1,
    "assistant",
    [
      "`Connection refused` 说明 Nginx 能解析到上游地址，但那个端口没有进程在听。方向是上游服务没起来，不是 Nginx 配置错。",
      "",
      "| 检查项 | 命令 | 结论 |",
      "| --- | --- | --- |",
      "| 端口监听 | `ss -lntp \\| grep 8080` | 空 = 进程没起来 |",
      "| 进程存活 | `systemctl status app-api` | 看是否 crash loop |",
      "| 启动日志 | `journalctl -u app-api -n 80 --no-pager` | 找首个异常 |",
      "",
      "如果进程反复重启，优先看日志里的端口占用和数据库连接超时。",
    ].join("\n"),
    44,
  ),
];

const s2Messages: ChatMessage[] = [
  message("m-s2-1", S2, "user", "Redis 内存快满了，能直接清 key 吗", 180),
  message(
    "m-s2-2",
    S2,
    "assistant",
    [
      "先别清。Redis 的 `used_memory` 高不一定是泄漏，也可能是没有设置淘汰策略。",
      "",
      "```bash",
      "redis-cli info memory | grep -E 'used_memory_human|maxmemory_human|maxmemory_policy'",
      "redis-cli --bigkeys",
      "```",
      "",
      "如果 `maxmemory_policy` 是 `noeviction`，写入会直接报 OOM，这时候才需要扩内存或调整策略。清 key 前先确认哪些 key 没有 TTL。",
    ].join("\n"),
    178,
  ),
];

const s3Messages: ChatMessage[] = [
  message("m-s3-1", S3, "user", "磁盘 100% 了，先删日志能救吗", 1440),
  message(
    "m-s3-2",
    S3,
    "assistant",
    [
      "能救，但要先确认是谁在写。盲目 `rm` 日志如果文件被进程占用，空间不会立刻释放。",
      "",
      "```bash",
      "df -h",
      "du -xh /var --max-depth=2 | sort -h | tail -20",
      "lsof +L1 | head -20",
      "```",
      "",
      "确认后优先 `truncate -s 0` 而不是删除，正在写的文件句柄不会失效。",
    ].join("\n"),
    1438,
  ),
];

const s5Messages: ChatMessage[] = Array.from({ length: 30 }, (_, index) => {
  const round = Math.floor(index / 2);
  const isUser = index % 2 === 0;
  return isUser
    ? message(
      `m-s5-${index}`,
      S5,
      "user",
      `第 ${round + 1} 轮：继续看第 ${round + 1} 段日志，重点看超时和重试次数。`,
      600 - index,
    )
    : message(
      `m-s5-${index}`,
      S5,
      "assistant",
      [
        `第 ${round + 1} 段的主要问题是重试放大了流量：`,
        "",
        "```bash",
        "grep -c 'retrying' /var/log/app/api.log",
        "```",
        "",
        "建议先把客户端重试上限降到 2 次，再加抖动，避免同时打回来。",
      ].join("\n"),
      599 - index,
    );
});

export const SEED_SESSIONS: ChatSession[] = [
  session(S1, "Nginx 502 排查", 44, "srv-prod-web-01", s1Messages, true),
  session(S2, "Redis 内存告警", 178, "srv-prod-db-01", s2Messages),
  session(S3, "磁盘写满应急", 1438, "srv-staging-api", s3Messages),
  session(S5, "网关超时与重试风暴分析（第 30 轮复盘）", 570, "srv-gw-node-07", s5Messages),
  session(S4, "新的对话", 5, undefined, []),
];

export const SEED_MESSAGES: Record<string, ChatMessage[]> = {
  [S1]: s1Messages,
  [S2]: s2Messages,
  [S3]: s3Messages,
  [S4]: [],
  [S5]: s5Messages,
};

export const SEED_APPROVAL: ApprovalRequest = {
  id: "apr-seed-1",
  sessionId: S1,
  serverId: "srv-prod-web-01",
  command: "systemctl restart app-api",
  cwd: "/opt/app",
  reason: "上游 8080 端口无进程监听，需要重启应用服务恢复流量",
  risk: "high",
  createdAt: iso(2),
};
