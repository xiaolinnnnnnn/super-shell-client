import type {
  PromptOptimizeResult,
  AgentInfo,
  ModelInfo,
} from "../../types/ai";
import type { ApprovalRequest } from "../../types/approval";
import type { ChatMessage, ChatSession } from "../../types/chat";
import type {
  SendMessageInput,
  StreamDelta,
  Unsubscribe,
} from "../../types/api";
import { AGENTS, MODELS, SEED_MESSAGES, SEED_SESSIONS } from "./fixtures";

const CHUNK_SIZE = 6;
const CHUNK_DELAY = 22;

interface Proposal {
  command: string;
  cwd: string;
  reason: string;
  risk: "low" | "medium" | "high";
}

interface Reply {
  intro: string;
  proposal?: Proposal;
  approved: string;
  rejected: string;
}

function buildReply(input: SendMessageInput): Reply {
  const text = input.content;

  if (/重启|restart|reload/.test(text)) {
    return {
      intro:
        "先确认服务当前状态，再决定是否重启。重启会中断正在处理的请求，建议在流量低点执行。",
      proposal: {
        command: "sudo systemctl restart nginx",
        cwd: "/etc/nginx",
        reason: "配置变更后需要重载 Nginx，但当前 error.log 仍有上游连接失败",
        risk: "medium",
      },
      approved: [
        "",
        "执行结果：",
        "",
        "```bash",
        "$ sudo systemctl restart nginx",
        "● nginx.service - A high performance web server",
        "     Active: active (running) since Wed 2026-10-28 09:36:02 CST",
        "```",
        "",
        "服务已起来。接着验证上游是否恢复：",
        "",
        "```bash",
        "curl -sS -o /dev/null -w '%{http_code}\\n' http://127.0.0.1:8080/healthz",
        "```",
        "",
        "返回 200 说明链路通了；仍然 502 就回到上游进程排查。",
      ].join("\n"),
      rejected: [
        "",
        "已取消重启。替代方案：先只重载配置，不断开连接。",
        "",
        "```bash",
        "sudo nginx -t && sudo nginx -s reload",
        "```",
        "",
        "如果问题在上游进程，重载 Nginx 不会解决，建议先看 `journalctl -u app-api -n 80`。",
      ].join("\n"),
    };
  }

  if (/删除|清理|rm |prune|释放/.test(text)) {
    return {
      intro:
        "清理日志前要先确认文件是否被进程占用，直接删除可能不释放空间。我更倾向于按修改时间清理，并保留最近 7 天。",
      proposal: {
        command: "sudo find /var/log -name '*.log' -mtime +7 -delete",
        cwd: "/var/log",
        reason: "磁盘使用率 77%，需要清理 7 天前的归档日志释放空间",
        risk: "high",
      },
      approved: [
        "",
        "清理完成：",
        "",
        "```bash",
        "$ df -h /",
        "Filesystem      Size  Used Avail Use% Mounted on",
        "/dev/nvme0n1p2   98G   52G   41G  56% /",
        "```",
        "",
        "释放约 19G。建议顺手给日志加轮转，避免下次再手动清：",
        "",
        "```bash",
        "sudo logrotate -d /etc/logrotate.d/app",
        "```",
      ].join("\n"),
      rejected: [
        "",
        "已取消删除。改为只读排查，先定位增长最快的目录：",
        "",
        "```bash",
        "du -xh /var --max-depth=2 | sort -h | tail -20",
        "```",
        "",
        "确认后再决定清哪个，避免误删审计日志。",
      ].join("\n"),
    };
  }

  if (/502|日志|error|报错|排查/.test(text)) {
    return {
      intro: [
        "从你描述的现象看，先分清是网关侧还是上游侧的问题。按这个顺序看：",
        "",
        "1. `error.log` 里的失败类型（`connect() failed` = 上游没监听；`upstream timed out` = 上游处理慢）",
        "2. 上游端口是否真的在听",
        "3. 进程是否在 crash-restart 循环",
        "",
        "```bash",
        "tail -n 50 /var/log/nginx/error.log",
        "ss -lntp | grep 8080",
        "systemctl status app-api",
        "```",
        "",
        "把这三段输出贴回来，我直接给结论。",
      ].join("\n"),
      approved: "",
      rejected: "",
    };
  }

  if (/磁盘|disk|空间|df/.test(text)) {
    return {
      intro: [
        "磁盘问题的判断顺序是：哪个分区满了 → 哪个目录在长 → 是不是已删除但被占用的文件。",
        "",
        "```bash",
        "df -h",
        "sudo du -xh / --max-depth=2 | sort -h | tail -20",
        "sudo lsof +L1 | head -20",
        "```",
        "",
        "`lsof +L1` 有输出说明空间被删掉的文件句柄占着，重启对应进程即可释放，不用删别的。",
      ].join("\n"),
      approved: "",
      rejected: "",
    };
  }

  return {
    intro: [
      "我先按「现状 → 风险 → 下一步」给你一个可执行的路径：",
      "",
      "1. 先只读确认现状（不要带 `-f`、不要在高峰期做变更）",
      "2. 把影响面限定在单台机器",
      "3. 每一步之后都验证一次",
      "",
      "```bash",
      "uptime",
      "free -h",
      "df -h",
      "```",
      "",
      "需要我针对某个具体服务给命令的话，告诉我服务名和当前报错。",
    ].join("\n"),
    approved: "",
    rejected: "",
  };
}

/**
 * AI 中枢：一期用脚本化回复 + 打字机流，未来由 Java SSE 代理驱动。
 * 审批请求通过 onApprovalRequested 推送，决定后继续输出执行结果。
 */
class AiHub {
  private deltaListeners = new Map<string, Set<(delta: StreamDelta) => void>>();
  private approvalListeners = new Set<(request: ApprovalRequest) => void>();
  private pendingApprovals: ApprovalRequest[] = [];
  /** 每个会话同时只有一条流在输出 */
  private streams = new Map<string, { timer: number; messageId: string }>();
  private pendingProposals = new Map<
    string,
    { request: ApprovalRequest; reply: Reply; messageId: string; sessionId: string }
  >();

  listModels(): Promise<ModelInfo[]> {
    return Promise.resolve(MODELS);
  }

  listAgents(): Promise<AgentInfo[]> {
    return Promise.resolve(AGENTS);
  }

  listSessions(query?: string): Promise<ChatSession[]> {
    const keyword = query?.trim().toLowerCase();
    const list = SEED_SESSIONS.filter((session) =>
      keyword ? session.title.toLowerCase().includes(keyword) : true,
    ).sort((a, b) => {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
    });
    return Promise.resolve(list.map((session) => ({ ...session })));
  }

  listMessages(sessionId: string): Promise<ChatMessage[]> {
    const messages = SEED_MESSAGES[sessionId] ?? [];
    return Promise.resolve(messages.map((message) => ({ ...message })));
  }

  sendMessage(input: SendMessageInput): Promise<{ messageId: string }> {
    const messageId = `msg-${crypto.randomUUID()}`;
    const reply = buildReply(input);

    window.setTimeout(() => {
      this.pump(input.sessionId, messageId, reply.intro, () => {
        if (!reply.proposal) return;
        const request: ApprovalRequest = {
          id: `apr-${crypto.randomUUID()}`,
          sessionId: input.sessionId,
          serverId: input.serverId ?? "srv-prod-web-01",
          command: reply.proposal.command,
          cwd: reply.proposal.cwd,
          reason: reply.proposal.reason,
          risk: reply.proposal.risk,
          createdAt: new Date().toISOString(),
        };
        this.pendingProposals.set(request.id, {
          request,
          reply,
          messageId,
          sessionId: input.sessionId,
        });
        this.emitApproval(request);
      });
    }, 220);

    return Promise.resolve({ messageId });
  }

  onMessageDelta(
    sessionId: string,
    cb: (delta: StreamDelta) => void,
  ): Unsubscribe {
    const listeners =
      this.deltaListeners.get(sessionId) ??
      new Set<(delta: StreamDelta) => void>();
    listeners.add(cb);
    this.deltaListeners.set(sessionId, listeners);
    return () => {
      listeners.delete(cb);
    };
  }

  stopGeneration(sessionId: string): Promise<void> {
    const stream = this.streams.get(sessionId);
    if (!stream) return Promise.resolve();
    window.clearTimeout(stream.timer);
    this.streams.delete(sessionId);
    this.emitDelta(sessionId, {
      id: stream.messageId,
      delta: "",
      done: true,
    });
    return Promise.resolve();
  }

  decideApproval(
    id: string,
    decision: "approved" | "rejected",
  ): Promise<void> {
    const pending = this.pendingProposals.get(id);
    if (!pending) return Promise.resolve();
    this.pendingProposals.delete(id);

    const tail =
      decision === "approved" ? pending.reply.approved : pending.reply.rejected;
    window.setTimeout(() => {
      this.pump(pending.sessionId, pending.messageId, tail, () => undefined);
    }, 260);
    return Promise.resolve();
  }

  onApprovalRequested(cb: (request: ApprovalRequest) => void): Unsubscribe {
    this.approvalListeners.add(cb);
    if (this.pendingApprovals.length > 0) {
      const buffered = this.pendingApprovals;
      this.pendingApprovals = [];
      queueMicrotask(() => buffered.forEach((request) => cb(request)));
    }
    return () => {
      this.approvalListeners.delete(cb);
    };
  }

  optimizePrompt(text: string): Promise<PromptOptimizeResult> {
    const trimmed = text.trim();
    const optimized = [
      `作为 Linux 运维专家，帮我处理下面这个问题。`,
      ``,
      `问题：${trimmed || "（未填写）"}`,
      ``,
      `已知上下文：`,
      `- 目标：远程服务器（我会提供 host 与用途）`,
      `- 系统：Ubuntu 24.04，Nginx + Java 应用`,
      `- 已做过的操作：（如有请补充）`,
      ``,
      `期望输出：`,
      `1. 先给结论与风险判断，不超过 3 句`,
      `2. 再给可复制的命令，逐条说明作用`,
      `3. 标注哪些命令有破坏性，需要人工确认`,
    ].join("\n");

    return new Promise((resolve) => {
      window.setTimeout(() => {
        resolve({
          optimized,
          notes: [
            "补充了角色与系统上下文，减少模型反问",
            "把「排查」拆成结论 / 命令 / 风险三段，输出更稳定",
            "显式要求标注破坏性操作，配合审批流",
          ],
        });
      }, 900);
    });
  }

  rollbackSession(
    _sessionId: string,
    _messageId: string,
  ): Promise<{ archived: number }> {
    // 归档数量以本地状态为准（Mock）；接 Java 后改用服务端返回值
    return Promise.resolve({ archived: 0 });
  }

  /* ---------------- 内部 ---------------- */

  private pump(
    sessionId: string,
    messageId: string,
    text: string,
    onDone: () => void,
  ): void {
    let offset = 0;

    const step = () => {
      if (offset >= text.length) {
        this.streams.delete(sessionId);
        this.emitDelta(sessionId, { id: messageId, delta: "", done: true });
        onDone();
        return;
      }
      const chunk = text.slice(offset, offset + CHUNK_SIZE);
      offset += CHUNK_SIZE;
      this.emitDelta(sessionId, { id: messageId, delta: chunk, done: false });
      const timer = window.setTimeout(step, CHUNK_DELAY);
      this.streams.set(sessionId, { timer, messageId });
    };

    if (!text) {
      queueMicrotask(() => {
        this.emitDelta(sessionId, { id: messageId, delta: "", done: true });
        onDone();
      });
      return;
    }
    this.streams.set(sessionId, { timer: 0, messageId });
    step();
  }

  private emitDelta(sessionId: string, delta: StreamDelta): void {
    const listeners = this.deltaListeners.get(sessionId);
    listeners?.forEach((listener) => listener(delta));
  }

  private emitApproval(request: ApprovalRequest): void {
    if (this.approvalListeners.size === 0) {
      this.pendingApprovals.push(request);
      return;
    }
    this.approvalListeners.forEach((listener) => listener(request));
  }
}

export const aiHub = new AiHub();
