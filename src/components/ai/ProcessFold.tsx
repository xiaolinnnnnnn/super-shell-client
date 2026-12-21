import { useEffect, useMemo, useState } from "react";
import { Icon } from "../ui/Icon";

import type { ChatProcess, ToolCallTrace } from "../../types/chat";
import { cn } from "../../utils/cn";
import { FlowRow } from "./FlowRow";
import { TextShimmer } from "./TextShimmer";
import { agentLabel, summarizeTool, toolIcon, toolKind } from "./processRow";
import "./ProcessFold.css";

/**
 * 一条回答的「执行过程」。
 *
 * <p>视觉与交互对齐 DeepSeek Harness：顶部是一条 33px 的运行摘要
 * （`已工作 12.4s` + 右侧 chevron，底部一根发丝线），展开后下面是若干
 * **24px 单行披露行**——深度思考 / 每次工具调用 / 每个子 agent 各占一行，
 * 行内是「图标 + 标题 · 摘要」，再点开才铺细节。
 *
 * <p>不再用卡片套卡片：整块只有透明底，层级全靠字号、字重、墨色与发丝线。
 * 执行中时整行文字走流光，结束后自动收拢成一行统计。
 */

interface ProcessFoldProps {
  process: ChatProcess;
  /** 消息状态：决定是否仍在执行 */
  finished: boolean;
}

/**
 * 已工作时长。
 *
 * <p>`finished` 时**绝不回落到 `Date.now()`**：以前停止 / 失败的轮次没有写 `finishedAt`，
 * 折叠标题就一直在走秒，看起来像还在执行。定格不到就干脆不给数字（返回 null），
 * 标题只显示「已停止」，比谎报一个还在涨的时长强。
 */
function elapsedSeconds(process: ChatProcess, finished: boolean): number | null {
  const end = process.finishedAt ?? (finished ? process.startedAt : Date.now());
  const seconds = (end - process.startedAt) / 1000;
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

function durationText(seconds: number): string {
  if (seconds < 60) return `${seconds < 10 ? seconds.toFixed(1) : Math.round(seconds)}s`;
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}m ${rest}s`;
}

/**
 * 深度思考行：折叠时只给「最新一段的首行」流光摘要，展开才铺完整推理正文。
 *
 * <p>摘要在推理过程中会随段落推进，这样"正在想什么"始终有一句可读的线索。
 */
function ReasoningFlowRow({
  text,
  active,
}: {
  text: string;
  active: boolean;
}) {
  const [open, setOpen] = useState(false);
  const summary = useMemo(() => {
    const lines = text
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean);
    const latest = lines[lines.length - 1] ?? "";
    return latest.split("**").join("");
  }, [text]);

  return (
    <FlowRow
      icon={<Icon name="sparkle" />}
      title="深度思考"
      summary={summary || "正在推理"}
      running={active}
      open={open && Boolean(text)}
      expandable={Boolean(text)}
      onToggle={() => setOpen((value) => !value)}
    >
      <div className="xl-proc__think">
        <p className="xl-proc__thinking">{text}</p>
      </div>
    </FlowRow>
  );
}

function ToolFlowRow({ tool }: { tool: ToolCallTrace }) {
  const [open, setOpen] = useState(false);
  const view = useMemo(() => summarizeTool(tool), [tool]);
  const hasBody = Boolean(view.body || tool.result?.trim());
  const duration =
    tool.finishedAt && tool.startedAt
      ? Math.max(0, (tool.finishedAt - tool.startedAt) / 1000)
      : null;

  return (
    <FlowRow
      icon={<Icon name={toolIcon(tool.name)} />}
      title={view.title}
      summary={view.summary}
      running={tool.status === "running"}
      open={open && hasBody}
      expandable={hasBody}
      keepSummaryWhenOpen
      onToggle={() => setOpen((value) => !value)}
      accessory={
        <span className="xl-proc__meta">
          {tool.status === "error" ? (
            <span className="xl-proc__meta-error">失败</span>
          ) : tool.status === "cancelled" ? (
            /* 用户中止 ≠ 工具失败：这里必须说「已中断」，否则会被当成执行出错 */
            <span>已中断</span>
          ) : (
            duration !== null &&
            duration >= 0.1 && <span>{duration.toFixed(1)}s</span>
          )}
        </span>
      }
    >
      <div className="xl-proc__detail">
        {view.body && (
          <section className="xl-proc__detail-block">
            <span className="xl-proc__detail-label">{view.argumentLabel}</span>
            <pre className="xl-proc__detail-text">{view.body}</pre>
          </section>
        )}
        {tool.result?.trim() && (
          <section className="xl-proc__detail-block">
            <span className="xl-proc__detail-label">输出</span>
            <pre
              className={cn(
                "xl-proc__detail-text",
                tool.status === "error" && "is-error",
              )}
            >
              {tool.result.trim()}
            </pre>
          </section>
        )}
      </div>
    </FlowRow>
  );
}

export function ProcessFold({ process, finished }: ProcessFoldProps) {
  /* null = 跟随运行状态（执行中自动展开，结束后自动收拢）；
   * 用户手动点过之后就以用户的选择为准。 */
  const [choice, setChoice] = useState<boolean | null>(null);

  /*
   * `finished` 是最终裁决：消息已经结束（done / error / stopped）时一律不认运行态。
   *
   * <p>只靠 thinkingActive / 工具状态判断的话，被用户中止的那一轮会把「运行中」留在字段里
   * （后端不会为半截的工具补一条结果），于是折叠标题继续流光、计时继续往上走 ——
   * 用户明明点了停止，界面却在说「还在跑」。数据侧的定格见 chatStore 的 settleProcess。
   */
  const running =
    !finished &&
    (process.thinkingActive ||
      process.tools.some((tool) => tool.status === "running") ||
      process.subAgents.some((agent) => agent.status === "running"));

  /* 一轮结束、下一轮又跑起来时回到自动模式 */
  useEffect(() => {
    if (running) setChoice(null);
  }, [running]);

  const expanded = choice ?? running;

  const thinkingText = process.thinking.trim();
  const hasThinking = Boolean(thinkingText) || process.thinkingActive;

  /*
   * 同一个子智能体会被上报两次：一次是派发工具（sshDiagnosisAgent 这条 tool_call），
   * 一次是 ADK 的 sub_agent 事件。两行都画就是重复，这里让工具行胜出
   * （它带任务、耗时与输出），只保留没有对应工具行的子智能体事件。
   */
  const coveredAgents = useMemo(
    () =>
      new Set(
        process.tools
          .filter((tool) => toolKind(tool.name) === "agent")
          .map((tool) => agentLabel(tool.name)),
      ),
    [process.tools],
  );
  const looseAgents = useMemo(
    () =>
      process.subAgents.filter(
        (agent) => !coveredAgents.has(agentLabel(agent.name)),
      ),
    [process.subAgents, coveredAgents],
  );

  const hasDetail =
    hasThinking || process.tools.length > 0 || process.subAgents.length > 0;

  /* 纯文本回答（没有任何过程）：不占位置 */
  if (!hasDetail && !running) return null;

  const seconds = elapsedSeconds(process, finished);
  const failed = process.stopReason === "error";
  const stopped = process.stopReason === "cancelled" || process.stopReason === "userStopped";

  const failedCount = process.tools.filter((tool) => tool.status === "error").length;

  const summaryParts: string[] = [];
  if (process.tools.length > 0) {
    summaryParts.push(`${process.tools.length} 次工具调用`);
  }
  /* 子智能体按名字去重计数：同一台子智能体既会有 tool_call 也会有 sub_agent 事件 */
  const agentNames = new Set([
    ...coveredAgents,
    ...looseAgents.map((agent) => agentLabel(agent.name)),
  ]);
  if (agentNames.size > 0) {
    summaryParts.push(`${agentNames.size} 个子智能体`);
  }
  if (process.step.current > 0) {
    summaryParts.push(
      `第 ${process.step.current}${process.step.max ? `/${process.step.max}` : ""} 步`,
    );
  }

  return (
    <section className={cn("xl-proc", running && "is-running")} data-open={expanded || undefined}>
      <button
        type="button"
        className="xl-proc__turn"
        aria-expanded={expanded}
        onClick={() => setChoice(!expanded)}
      >
        <span className="xl-proc__turn-label">
          {running ? (
            <TextShimmer active>
              {`执行中${seconds !== null ? ` ${durationText(seconds)}` : ""}`}
            </TextShimmer>
          ) : stopped ? (
            "已停止"
          ) : failed ? (
            <span className="xl-proc__turn-failed">执行失败</span>
          ) : (
            <>
              {"已工作"}
              {seconds !== null && (
                <span className="xl-proc__turn-num">{durationText(seconds)}</span>
              )}
            </>
          )}
        </span>

        {summaryParts.length > 0 && (
          <>
            <span className="xl-proc__turn-sep" aria-hidden />
            <span className="xl-proc__turn-summary">
              {summaryParts.join(" · ")}
              {failedCount > 0 && (
                <span className="xl-proc__turn-failed">（{failedCount} 次失败）</span>
              )}
            </span>
          </>
        )}

        <Icon
          name={expanded ? "chevron-down" : "chevron-right"}
          className="xl-proc__turn-chevron"
        />
      </button>

      {expanded && (
        <div className="xl-proc__rows">
          {hasThinking && (
            <ReasoningFlowRow
              text={thinkingText}
              active={process.thinkingActive || (!finished && !thinkingText)}
            />
          )}

          {process.tools.map((tool) => (
            <ToolFlowRow key={tool.id} tool={tool} />
          ))}

          {looseAgents.map((agent) => (
            <FlowRow
              key={agent.id}
              icon={<Icon name="organization" />}
              title="子智能体"
              /* 右侧小字 = 被派发的具体子智能体名字 */
              summary={agentLabel(agent.name)}
              running={agent.status === "running"}
              open={false}
              expandable={false}
              onToggle={() => undefined}
              accessory={
                <span className="xl-proc__meta">
                  {agent.status === "error" ? (
                    <span className="xl-proc__meta-error">派发失败</span>
                  ) : agent.status === "cancelled" ? (
                    "已中断"
                  ) : agent.status === "running" ? (
                    "执行中"
                  ) : (
                    "已完成"
                  )}
                </span>
              }
            />
          ))}

          {process.fallback && (
            <FlowRow
              icon={<Icon name="plug" />}
              title="普通模式"
              summary="本次回复已一次性显示"
              open={false}
              expandable={false}
              onToggle={() => undefined}
            />
          )}
        </div>
      )}
    </section>
  );
}
