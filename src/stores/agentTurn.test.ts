import { describe, expect, it } from "vitest";
import {
  applyTextSegment,
  joinTextSegments,
  mergeStreamedText,
  type TextSegments,
} from "./agentTurn";

/**
 * 正文分段（新协议）：后端给每段一个段号，前端按段号整段替换。
 *
 * <p>真实事故的形态：模型在工具调用前后各说一段，第二段开头与第一段几乎一样
 * （只差两个字），旧的「前缀合并」既判不出是新段落、又判不出是旧帧，
 * 结果同一段旁白出现三遍、结论出现两遍，还会把 `## ` 开头吞掉。
 */
describe("applyTextSegment", () => {
  const narration = "我先按 502 的标准排查顺序在服务器上实际采集一轮证据，这样和结果一起给你。";
  const restated =
    "我先按 502 的标准排查顺序在服务器上实际采集一轮证据，这样顺序和结果一起给你。\n\n## Nginx";
  const conclusion = "## Nginx 502 排查顺序\n\n核心结论：没有真实的 502。";

  it("同段续写：后一帧覆盖同一段，不拼接", () => {
    const segments: TextSegments = new Map();
    expect(applyTextSegment(segments, 0, "我先按 502")).toBe("我先按 502");
    expect(applyTextSegment(segments, 0, narration)).toBe(narration);
  });

  it("新段开头与旧段几乎相同，也只能各出现一次", () => {
    const segments: TextSegments = new Map();
    applyTextSegment(segments, 0, narration);
    const joined = applyTextSegment(segments, 1, restated);
    /* 段间补空行：否则 restated 开头的 ## 会粘在句号后面，Markdown 不当标题渲染 */
    expect(joined).toBe(narration + "\n\n" + restated);
    expect(joined.split("我先按 502 的标准排查顺序").length - 1).toBe(2);
    expect(joined).toContain("\n\n## Nginx");
  });

  it("重复帧整段重放不翻倍（幂等）", () => {
    const segments: TextSegments = new Map();
    applyTextSegment(segments, 1, restated);
    expect(applyTextSegment(segments, 1, restated)).toBe(restated);
  });

  it("前一段已以换行结尾时不重复补空行", () => {
    const segments: TextSegments = new Map();
    applyTextSegment(segments, 0, "第一段\n");
    expect(applyTextSegment(segments, 1, "第二段")).toBe("第一段\n第二段");
  });

  it("迟到的旧段帧只更新自己那一段，不顶掉后面的段", () => {
    const segments: TextSegments = new Map();
    applyTextSegment(segments, 0, narration);
    applyTextSegment(segments, 1, restated);
    applyTextSegment(segments, 2, conclusion);
    const joined = applyTextSegment(segments, 0, narration + "（补充）");
    expect(joined.startsWith(narration + "（补充）")).toBe(true);
    expect(joined.endsWith(conclusion)).toBe(true);
    expect(joined.split("## Nginx 502 排查顺序").length - 1).toBe(1);
  });

  it("乱序到达也按段号拼接，不会把段落拼串", () => {
    const segments: TextSegments = new Map();
    applyTextSegment(segments, 1, "第二段");
    applyTextSegment(segments, 0, "第一段");
    expect(joinTextSegments(segments)).toBe("第一段\n\n第二段");
  });

  it("空帧只重算拼接结果，不写空段", () => {
    const segments: TextSegments = new Map();
    applyTextSegment(segments, 0, "第一段");
    expect(applyTextSegment(segments, 1, "")).toBe("第一段");
    expect(segments.has(1)).toBe(false);
  });
});

/**
 * 流式正文合并规则（旧后端兼容路径，没有 segmentNo 时才走）。
 */
describe("mergeStreamedText", () => {
  it("空起点直接用新内容", () => {
    expect(mergeStreamedText("", "巡检完成")).toBe("巡检完成");
  });

  it("正常流式增量：新全文包含旧内容时替换", () => {
    expect(mergeStreamedText("巡检", "巡检完成")).toBe("巡检完成");
  });

  it("重复帧不重复追加", () => {
    expect(mergeStreamedText("巡检完成", "巡检完成")).toBe("巡检完成");
  });

  it("旧帧回放不让正文倒退", () => {
    expect(mergeStreamedText("巡检完成，发现高危端口", "巡检完成")).toBe(
      "巡检完成，发现高危端口",
    );
  });

  it("新一段正文接着写，不覆盖已输出内容", () => {
    expect(mergeStreamedText("先说结论：资源健康。", "安全维度有异常。")).toBe(
      "先说结论：资源健康。安全维度有异常。",
    );
  });

  it("太短的内容即使碰巧是前缀也照常拼接", () => {
    expect(mergeStreamedText("好的，继续", "好的")).toBe("好的，继续好的");
  });
});
