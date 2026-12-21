import { memo, useEffect, useMemo, useRef } from "react";
import { renderMarkdown } from "../../utils/markdown";
import { toast } from "../../stores/toastStore";
import "./MarkdownView.css";

/** 内容没变就跳过整块（流式输出时历史消息的内容是不变的） */
export const MarkdownView = memo(function MarkdownView({
  content,
}: {
  content: string;
}) {
  const html = useMemo(() => renderMarkdown(content), [content]);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = ref.current;
    if (!root) return;

    root.querySelectorAll<HTMLPreElement>("pre").forEach((pre) => {
      if (pre.parentElement?.classList.contains("xl-code")) return;
      const wrapper = document.createElement("div");
      wrapper.className = "xl-code";

      const bar = document.createElement("div");
      bar.className = "xl-code__bar";
      const language =
        pre.querySelector("code")?.className.match(/language-([\w-]+)/)?.[1] ??
        "text";
      const label = document.createElement("span");
      label.className = "xl-code__lang";
      label.textContent = language;
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "xl-code__copy";
      copy.textContent = "复制";
      copy.addEventListener("click", () => {
        void navigator.clipboard
          .writeText(pre.textContent ?? "")
          .then(() => {
            copy.textContent = "已复制";
            window.setTimeout(() => {
              copy.textContent = "复制";
            }, 1400);
          })
          .catch(() => toast.error("复制失败", "当前环境不允许访问剪贴板"));
      });
      bar.append(label, copy);

      pre.parentNode?.insertBefore(wrapper, pre);
      wrapper.append(bar, pre);
    });
  }, [html]);

  return (
    <div
      ref={ref}
      className="xl-md xl-selectable"
      // 已通过 DOMPurify 清洗
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
});
