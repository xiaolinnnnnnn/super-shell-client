import { describe, expect, it } from "vitest";
import { cellsToHtml, type SnapshotCell } from "./terminalSnapshot";

const text = (value: string, extra: Partial<SnapshotCell> = {}): SnapshotCell => ({
  text: value,
  ...extra,
});

describe("cellsToHtml", () => {
  it("把相邻同样式单元格合并成一个 span", () => {
    const html = cellsToHtml([
      [text("h", { fg: "#111111" }), text("i", { fg: "#111111" })],
    ]);
    expect(html).toBe('<span style="color:#111111">hi</span>');
  });

  it("样式变化处断开", () => {
    const html = cellsToHtml([
      [text("a", { fg: "#111111" }), text("b", { fg: "#222222" })],
    ]);
    expect(html).toBe(
      '<span style="color:#111111">a</span><span style="color:#222222">b</span>',
    );
  });

  it("默认样式不包 span，直接输出文本", () => {
    expect(cellsToHtml([[text("r"), text("o"), text("o"), text("t")]])).toBe("root");
  });

  it("转义 HTML 特殊字符，避免终端输出被当成标签", () => {
    const html = cellsToHtml([[text("<"), text("&"), text(">")]]);
    expect(html).toBe("&lt;&amp;&gt;");
  });

  it("行之间用换行分隔，空行保留占位", () => {
    const html = cellsToHtml([[text("a")], [], [text("b")]]);
    expect(html).toBe("a\n\nb");
  });

  it("粗体 / 斜体 / 下划线写进样式", () => {
    const html = cellsToHtml([
      [text("x", { fg: "#ffffff", bold: true, italic: true, underline: true })],
    ]);
    expect(html).toContain("font-weight:700");
    expect(html).toContain("font-style:italic");
    expect(html).toContain("text-decoration:underline");
  });

  it("背景色独立于前景色输出", () => {
    const html = cellsToHtml([[text("y", { bg: "#123456" })]]);
    expect(html).toBe('<span style="background-color:#123456">y</span>');
  });
});
