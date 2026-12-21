import { describe, expect, it } from "vitest";
import type { ToolCallTrace } from "../../types/chat";
import { agentLabel, summarizeTool, toolKind } from "./processRow";

const trace = (patch: Partial<ToolCallTrace>): ToolCallTrace => ({
  id: "t",
  name: "executeCommand",
  status: "success",
  startedAt: 0,
  ...patch,
});

/**
 * 行语义：左侧类别固定为「执行命令 / 子智能体 / 工具调用」，
 * 右侧小字必须是**具体对象**（命令 / 子智能体名 / 工具名）。
 * 这些断言直接对应后端 `tool_call` 事件的 toolName + toolArgs。
 */
describe("summarizeTool", () => {
  it("执行命令：右侧显示具体命令", () => {
    const view = summarizeTool(
      trace({ args: JSON.stringify({ command: "ss -lntp | grep 8080" }) }),
    );
    expect(view.title).toBe("执行命令");
    expect(view.summary).toBe("ss -lntp | grep 8080");
    expect(view.argumentLabel).toBe("命令");
    expect(view.body).toBe("ss -lntp | grep 8080");
  });

  it("执行命令：多行命令只取第一行做摘要", () => {
    const view = summarizeTool(
      trace({ args: JSON.stringify({ command: "cd /var/www\nls -la" }) }),
    );
    expect(view.summary).toBe("cd /var/www");
    expect(view.body).toBe("cd /var/www\nls -la");
  });

  it("执行命令：缺参数时摘要留空，不拿输出冒充命令", () => {
    const view = summarizeTool(trace({ args: undefined, result: "LISTEN 0 511" }));
    expect(view.title).toBe("执行命令");
    expect(view.summary).toBe("");
  });

  it("子智能体派发：右侧显示具体子智能体名", () => {
    const view = summarizeTool(
      trace({
        name: "sshDiagnosisAgent",
        args: JSON.stringify({ request: "排查 app-api 为什么没监听 8080" }),
      }),
    );
    expect(view.title).toBe("子智能体");
    expect(view.summary).toBe("诊断子智能体");
    expect(view.argumentLabel).toBe("任务");
    expect(view.body).toBe("排查 app-api 为什么没监听 8080");
  });

  it("子智能体：未知名字原样显示", () => {
    expect(agentLabel("myCustomAgent")).toBe("myCustomAgent");
    const view = summarizeTool(trace({ name: "batchSubAgentDispatch" }));
    expect(view.summary).toBe("批量派发子智能体");
  });

  it("工具调用：右侧显示具体工具名", () => {
    const view = summarizeTool(
      trace({ name: "webSearch", args: JSON.stringify({ query: "nginx 502" }) }),
    );
    expect(view.title).toBe("工具调用");
    expect(view.summary).toBe("webSearch");
    expect(view.argumentLabel).toBe("任务");
    expect(view.body).toBe("nginx 502");
  });

  it("工具类别判定", () => {
    expect(toolKind("executeCommand")).toBe("command");
    expect(toolKind("sshDiagnosisAgent")).toBe("agent");
    expect(toolKind("planAndDispatchSubAgents")).toBe("agent");
    expect(toolKind("webSearch")).toBe("tool");
  });

  it("参数不是合法 JSON 时原样铺开", () => {
    const view = summarizeTool(trace({ name: "webSearch", args: "plain text" }));
    expect(view.summary).toBe("webSearch");
    expect(view.body).toBe("plain text");
  });

  /**
   * 子 Agent 的工具事件曾经用 `String.valueOf(map)` 拼参数，
   * 产出 `{command=...}` 这种 Java toString 形态（不是 JSON）。
   */
  describe("Java Map.toString 形态的参数", () => {
    it("执行命令仍能取到命令", () => {
      const view = summarizeTool(
        trace({ args: "{command=ss -lntp | grep 8080}" }),
      );
      expect(view.title).toBe("执行命令");
      expect(view.summary).toBe("ss -lntp | grep 8080");
      expect(view.argumentLabel).toBe("命令");
    });

    it("命令里带空格、管道、分号也不会被截断", () => {
      const view = summarizeTool(
        trace({ args: "{command=for f in a b; do echo $f | wc -l; done}" }),
      );
      expect(view.summary).toBe("for f in a b; do echo $f | wc -l; done");
    });

    it("多参数形态只取命令本身", () => {
      const view = summarizeTool(
        trace({ args: "{command=ls -la, timeout=5}" }),
      );
      expect(view.summary).toBe("ls -la");
    });

    it("派发任务同样取得到", () => {
      const view = summarizeTool(
        trace({
          name: "sshDiagnosisAgent",
          args: "{request=排查 app-api 为什么没监听 8080}",
        }),
      );
      expect(view.title).toBe("子智能体");
      expect(view.summary).toBe("诊断子智能体");
      expect(view.body).toBe("排查 app-api 为什么没监听 8080");
    });
  });
});
