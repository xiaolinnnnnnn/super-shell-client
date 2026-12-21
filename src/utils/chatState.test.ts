import { describe, expect, it } from "vitest";
import type { ChatProcess } from "../types/chat";
import { isDraftSessionId, isListedSession, isSessionInvalidError, resolveRemoteId, settleProcess } from "./chatState";

/** 构造一个"正在跑"的过程快照：思考中 + 一个跑着的工具 + 一个跑着的子智能体 */
function runningProcess(): ChatProcess {
  return {
    thinking: "先看看端口",
    thinkingActive: true,
    tools: [
      { id: "call-1", name: "executeCommand", status: "running", startedAt: 1000 },
      { id: "call-2", name: "executeCommand", status: "success", startedAt: 900, finishedAt: 950 },
    ],
    subAgents: [
      { id: "agent-sshDiagnosisAgent", name: "sshDiagnosisAgent", status: "running" },
      { id: "agent-sshChangeAgent", name: "sshChangeAgent", status: "done" },
    ],
    step: { current: 1, max: 50 },
    startedAt: 1000,
  };
}

describe("settleProcess", () => {
  it("中止后思考不再活跃，并写入终止原因与结束时间", () => {
    const settled = settleProcess(runningProcess(), 5000);
    expect(settled.thinkingActive).toBe(false);
    expect(settled.finishedAt).toBe(5000);
    expect(settled.stopReason).toBe("cancelled");
  });

  it("跑着的工具标成 cancelled（不是 error），已完成的保持不变", () => {
    const [running, done] = settleProcess(runningProcess(), 5000).tools;
    expect(running.status).toBe("cancelled");
    expect(running.finishedAt).toBe(5000);
    expect(done.status).toBe("success");
    expect(done.finishedAt).toBe(950);
  });

  it("跑着的子智能体标成 cancelled，已完成的保持不变", () => {
    const [running, done] = settleProcess(runningProcess(), 5000).subAgents;
    expect(running.status).toBe("cancelled");
    expect(done.status).toBe("done");
  });

  it("已有 finishedAt / stopReason 时不被覆盖（后端先回来的原因优先）", () => {
    const source: ChatProcess = {
      ...runningProcess(),
      finishedAt: 4200,
      stopReason: "error",
    };
    const settled = settleProcess(source, 9000);
    expect(settled.finishedAt).toBe(4200);
    expect(settled.stopReason).toBe("error");
  });
});

describe("resolveRemoteId", () => {
  it("有 remoteId 就直接用", () => {
    expect(resolveRemoteId({ id: "sess-abc", remoteId: "be-1" })).toBe("be-1");
  });

  it("草稿 id 且没有 remoteId / 映射 → undefined（后端没有这条记录）", () => {
    expect(resolveRemoteId({ id: "sess-abc" })).toBeUndefined();
  });

  it("草稿 id 但 agentTurn 有映射 → 用映射", () => {
    expect(resolveRemoteId({ id: "sess-abc" }, "be-2")).toBe("be-2");
  });

  it("历史会话的 id 本身就是后端 id", () => {
    expect(resolveRemoteId({ id: "4f2c1b90-aaaa-bbbb-cccc-1234567890ab" })).toBe(
      "4f2c1b90-aaaa-bbbb-cccc-1234567890ab",
    );
  });
});

describe("isDraftSessionId", () => {
  it("只认 sess- 前缀", () => {
    expect(isDraftSessionId("sess-1")).toBe(true);
    expect(isDraftSessionId("be-1")).toBe(false);
    expect(isDraftSessionId("")).toBe(false);
  });
});

describe("isListedSession", () => {
  it("草稿（后端没有记录）不进历史列表", () => {
    expect(isListedSession({ id: "sess-1", messageCount: 3 })).toBe(false);
  });

  it("有后端记录但 0 条消息的空会话也不进列表", () => {
    expect(
      isListedSession({ id: "be-empty", remoteId: "be-empty", messageCount: 0 }),
    ).toBe(false);
  });

  it("有后端记录且聊过内容的会话才进列表", () => {
    expect(
      isListedSession({ id: "be-1", remoteId: "be-1", messageCount: 4 }),
    ).toBe(true);
  });

  it("历史会话（列表从库里拉回的，id 即后端 id）直接算已落库", () => {
    expect(
      isListedSession({ id: "4f2c1b90-aaaa-bbbb-cccc-1234567890ab", messageCount: 1 }),
    ).toBe(true);
  });

  it("草稿刚转正（有 remoteId）且已有一条消息 → 立刻可出现在列表", () => {
    expect(
      isListedSession({ id: "sess-9", remoteId: "be-9", messageCount: 1 }),
    ).toBe(true);
  });
});

describe("isSessionInvalidError", () => {
  it("ADK 的 Session not found 算会话失效", () => {
    expect(
      isSessionInvalidError("ADK Runner error: Session not found: abc for user default"),
    ).toBe(true);
  });

  it("后端中文提示的会话不存在 / 已关闭都算", () => {
    expect(isSessionInvalidError("SSH 终端会话不存在或已关闭: t-1")).toBe(true);
    expect(isSessionInvalidError("会话已失效，请新建对话")).toBe(true);
  });

  it("模型鉴权 / 网络错误不归为会话失效（重试没有意义）", () => {
    expect(isSessionInvalidError("401 Unauthorized")).toBe(false);
    expect(isSessionInvalidError("connection reset")).toBe(false);
    expect(isSessionInvalidError(undefined)).toBe(false);
  });
});
