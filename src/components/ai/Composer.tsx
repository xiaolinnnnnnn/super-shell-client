import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "../ui/Icon";

import { useChatStore } from "../../stores/chatStore";
import { cn } from "../../utils/cn";
import { Button, IconButton, TextArea } from "../ui";
import { AgentPicker } from "./AgentPicker";
import { ModelPicker } from "./ModelPicker";
import { OptimizePromptButton } from "./OptimizePromptButton";
import { PermissionPicker } from "./PermissionPicker";
import { VoiceButton } from "./VoiceButton";

const MIN_HEIGHT = 64;
const MAX_HEIGHT = 200;

/** AI 输入区：自适应高度、IME 安全发送、权限警示、优化对比卡 */
export function Composer() {
  const draft = useChatStore((state) => state.draft);
  const setDraft = useChatStore((state) => state.setDraft);
  const send = useChatStore((state) => state.send);
  const stop = useChatStore((state) => state.stop);
  const sessionId = useChatStore((state) => state.activeSessionId);
  const streamingSessionId = useChatStore((state) => state.streamingSessionId);
  const optimized = useChatStore((state) => state.optimized);
  const optimizeSource = useChatStore((state) => state.optimizeSource);
  const adoptOptimized = useChatStore((state) => state.adoptOptimized);
  const discardOptimized = useChatStore((state) => state.discardOptimized);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [composing, setComposing] = useState(false);

  const streaming = sessionId !== null && streamingSessionId === sessionId;
  const canSend = draft.trim().length > 0 && !streaming;

  /**
   * 按内容量一次高度。
   *
   * <p>顺序很重要：先 `auto` 清掉内联高度，浏览器才会按当前**宽度**重新折行算 scrollHeight。
   */
  const measure = useCallback(() => {
    const node = textareaRef.current;
    if (!node) return;
    /*
     * 宽度还没定就不要量：面板首帧可能被 `--xl-aux-w: 0px` 撑成 0 宽，
     * 这时按 0 宽折行算出来的 scrollHeight 是假的（一行字能折成几十行），
     * 写进 style 就是把输入框撑到上限。等真的有宽度了由 ResizeObserver 再量。
     */
    if (node.clientWidth < 24) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(
      MAX_HEIGHT,
      Math.max(MIN_HEIGHT, node.scrollHeight),
    )}px`;
  }, []);

  /* 内容变化：布局阶段就量，避免先画一帧旧高度再跳 */
  useLayoutEffect(() => {
    measure();
  }, [draft, measure]);

  /**
   * 宽度变化也要重量。
   *
   * <p>这是「首次打开输入框特别大」的根因：面板宽度由 `--xl-aux-w` 下发，
   * 首帧量高度时宽度还没定（或还在过渡），文本按**窄宽度**折行 → scrollHeight 很大 →
   * 被撑到上限。等用户点进来敲第一个字再触发一次，宽度已经是正确值，于是"又自己好了"。
   *
   * <p>这里监听 textarea 的**宽度**（不是高度，避免被自己写的高度回调成死循环），
   * 宽度一变就重新折行量一次，从根上不依赖"用户必须先点一下"。
   */
  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    let lastWidth = -1;
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0;
      /* 只认宽度变化：高度变化是本方法自己写进去的，跟着响应会变成死循环 */
      if (Math.abs(width - lastWidth) < 1) return;
      lastWidth = width;
      measure();
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure]);

  const focusEnd = () => {
    const node = textareaRef.current;
    if (!node) return;
    node.focus();
    node.setSelectionRange(node.value.length, node.value.length);
  };

  const submit = () => {
    const text = draft.trim();
    if (!text || streaming) return;
    void send(text);
    window.requestAnimationFrame(focusEnd);
  };

  const adopt = () => {
    adoptOptimized();
    window.requestAnimationFrame(focusEnd);
  };

  return (
    <div className="xl-composer">
      {optimized && (
        <section className="xl-optimize" aria-label="提示词优化对比">
          <header className="xl-optimize__header">
            <Icon name="sparkle" aria-hidden />
            <span className="xl-optimize__title">提示词优化建议</span>
            <IconButton
              icon="close"
              label="放弃优化结果"
              onClick={discardOptimized}
            />
          </header>

          <div className="xl-optimize__compare">
            <div className="xl-optimize__col">
              <span className="xl-optimize__label">原文</span>
              <pre className="xl-optimize__text xl-optimize__text--old">
                {optimizeSource}
              </pre>
            </div>
            <div className="xl-optimize__col">
              <span className="xl-optimize__label xl-optimize__label--new">
                优化后
              </span>
              <pre className="xl-optimize__text">{optimized.optimized}</pre>
            </div>
          </div>

          {optimized.notes.length > 0 && (
            <ul className="xl-optimize__notes">
              {optimized.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          )}

          <footer className="xl-optimize__footer">
            <Button size="sm" onClick={discardOptimized}>
              放弃
            </Button>
            <Button size="sm" variant="primary" onClick={adopt}>
              采用
            </Button>
          </footer>
        </section>
      )}

      {/* 不再包一层输入卡片：文本区与工具行直接铺在 .xl-composer 上，
       * 靠面板自身的微色差区分区域，hover / focus 均无动画。 */}
      <TextArea
        ref={textareaRef}
        className="xl-composer__textarea"
        rows={2}
        placeholder="今天帮您做些什么？"
        aria-label="向 AI 描述你的问题"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            // 逐级取消：先收起优化对比卡，再停止生成；不主动清空草稿
            if (optimized) {
              event.preventDefault();
              discardOptimized();
              return;
            }
            if (streaming) {
              event.preventDefault();
              void stop();
            }
            return;
          }
          if (event.key !== "Enter" || event.shiftKey) return;
          if (event.nativeEvent.isComposing || composing) return;
          event.preventDefault();
          submit();
        }}
      />

      {/* 两组同行：左组 = 会话配置（智能体 / 模型 / 权限），右组 = 输入动作（语音 / 优化 / 发送）。
       * 中间的弹性spacer 把右组钉在行尾，窗口收窄时整组一起移动、不会被拆散。 */}
      <div className="xl-composer__tools">
        <div className="xl-composer__group xl-composer__group--modes">
          <AgentPicker />
          <ModelPicker />
          <PermissionPicker />
        </div>

        <span className="xl-composer__spacer" />

        <span className="xl-composer__divider" aria-hidden />

        <div className="xl-composer__group xl-composer__group--actions">
          <VoiceButton />
          <OptimizePromptButton />
          {draft.length > 2000 && (
            <span
              className={cn(
                "xl-composer__count",
                draft.length > 4000 && "is-over",
              )}
            >
              {draft.length} 字
            </span>
          )}
          {streaming ? (
            <Button
              size="sm"
              className="xl-composer__send"
              icon="debug-stop"
              aria-label="停止生成"
              title="停止生成（Esc）"
              onClick={() => void stop()}
            />
          ) : (
            /* 只留飞机图标（朝上）：与左侧两个图标按钮同组、同尺寸 */
            <Button
              size="sm"
              variant="primary"
              className="xl-composer__send"
              icon="send"
              aria-label="发送"
              title="发送（Enter）"
              disabled={!canSend}
              onClick={submit}
            />
          )}
        </div>
      </div>
    </div>
  );
}
