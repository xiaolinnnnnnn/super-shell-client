import { useChatStore } from "../../stores/chatStore";

const QUICK_PROMPTS = [
  "帮我看一下 Nginx 502 的排查顺序",
  "磁盘快满了，安全地清理日志该怎么做",
  "如何确认 8080 端口是否被正确监听",
  "给我一条检查服务重启后健康状态的命令",
];

export function ChatEmpty() {
  const send = useChatStore((state) => state.send);

  return (
    <div className="xl-chat-empty">
      <span className="xl-chat-empty__icon" aria-hidden>
        <i className="codicon codicon-sparkle" />
      </span>
      <p className="xl-chat-empty__title">描述现象，AI 给出可执行路径</p>
      <p className="xl-chat-empty__desc">
        AI 会先给结论与风险判断，再给出命令；执行前需要你审批。
      </p>
      <div className="xl-chat-empty__prompts">
        {QUICK_PROMPTS.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="xl-chat-empty__prompt"
            onClick={() => void send(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>
    </div>
  );
}
