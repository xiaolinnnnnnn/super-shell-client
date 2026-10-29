import { useEffect, useRef, useState } from "react";
import { useApprovalStore } from "../../stores/approvalStore";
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
  const mode = useApprovalStore((state) => state.mode);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [composing, setComposing] = useState(false);

  const streaming = sessionId !== null && streamingSessionId === sessionId;
  const canSend = draft.trim().length > 0 && !streaming;

  useEffect(() => {
    const node = textareaRef.current;
    if (!node) return;
    node.style.height = "auto";
    node.style.height = `${Math.min(
      MAX_HEIGHT,
      Math.max(MIN_HEIGHT, node.scrollHeight),
    )}px`;
  }, [draft]);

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
      {mode === "full" && (
        <div className="xl-composer__warning" role="alert">
          <i className="codicon codicon-warning" aria-hidden />
          <span>完全访问：AI 将直接执行命令，不再逐条询问</span>
        </div>
      )}

      {optimized && (
        <section className="xl-optimize" aria-label="提示词优化对比">
          <header className="xl-optimize__header">
            <i className="codicon codicon-sparkle" aria-hidden />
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
        placeholder="描述现象或粘贴报错，Enter 发送，Shift+Enter 换行"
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
