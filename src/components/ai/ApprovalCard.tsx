import { useEffect, useRef, useState } from "react";
import type { ApprovalRequest } from "../../types/approval";
import { useApprovalStore } from "../../stores/approvalStore";
import { toast, useToastStore } from "../../stores/toastStore";
import { Button } from "../ui";
import { cn } from "../../utils/cn";

const RISK_LABEL = { low: "低风险", medium: "中风险", high: "高风险" } as const;

/** 自动审批模式下，卡片停留时长 */
const AUTO_DELAY = 1200;

/** 自动放行后的撤销窗口 */
const REVERT_WINDOW = 5000;

export function ApprovalCard({ request }: { request: ApprovalRequest }) {
  const decide = useApprovalStore((state) => state.decide);
  const revert = useApprovalStore((state) => state.revert);
  const addRule = useApprovalStore((state) => state.addRule);
  const mode = useApprovalStore((state) => state.mode);
  const cardRef = useRef<HTMLDivElement>(null);
  // 高风险命令任何模式都强制人工确认，不做倒计时
  const auto = mode === "auto" && request.risk !== "high";
  const [remaining, setRemaining] = useState(auto ? AUTO_DELAY : 0);

  useEffect(() => {
    cardRef.current?.focus();
  }, []);

  useEffect(() => {
    if (!auto) return;
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const left = AUTO_DELAY - (Date.now() - startedAt);
      if (left <= 0) {
        window.clearInterval(timer);
        setRemaining(0);
        void decide(request.id, "approved").then(() => {
          // A-05：自动执行后 5 秒内可撤销
          useToastStore.getState().push(
            {
              tone: "warning",
              title: "已自动执行命令",
              description: `${request.command} · 5 秒内可撤销`,
              action: {
                label: "撤销",
                run: () => {
                  if (revert(request.id)) {
                    toast.success("已撤销自动执行", request.command);
                  }
                },
              },
            },
            REVERT_WINDOW,
          );
        });
        return;
      }
      setRemaining(left);
    }, 80);
    return () => window.clearInterval(timer);
  }, [auto, decide, request.command, request.id, revert]);

  const approve = (always = false) => {
    if (always) {
      const prefix = request.command.trim().split(/\s+/).slice(0, 2).join(" ");
      addRule({ match: "prefix", pattern: prefix, action: "allow" });
      toast.info("已加入自定义允许规则", prefix);
    }
    void decide(request.id, "approved");
  };

  const reject = () => void decide(request.id, "rejected");

  return (
    <div
      ref={cardRef}
      className={cn("xl-approval", `xl-approval--${request.risk}`)}
      role="group"
      aria-label="命令执行审批"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "a" || event.key === "A") {
          event.preventDefault();
          approve();
        } else if (event.key === "r" || event.key === "R") {
          event.preventDefault();
          reject();
        }
      }}
    >
      <header className="xl-approval__header">
        <i
          className={cn("codicon", auto ? "codicon-zap" : "codicon-shield")}
          aria-hidden
        />
        <span className="xl-approval__title">
          {auto ? "即将自动执行" : "请求执行命令"}
        </span>
        {auto && (
          <span className="xl-approval__countdown" aria-live="polite">
            {(remaining / 1000).toFixed(1)}s
          </span>
        )}
        <span className={cn("xl-badge", `xl-badge--risk-${request.risk}`)}>
          {RISK_LABEL[request.risk]}
        </span>
      </header>

      {auto && (
        <div className="xl-approval__progress" aria-hidden>
          <span style={{ width: `${(remaining / AUTO_DELAY) * 100}%` }} />
        </div>
      )}

      <div className="xl-approval__command xl-selectable">
        <code>{request.command}</code>
        <button
          type="button"
          className="xl-approval__copy"
          aria-label="复制命令"
          onClick={() => {
            void navigator.clipboard
              .writeText(request.command)
              .then(() => toast.success("已复制命令"))
              .catch(() => toast.error("复制失败", "当前环境不允许访问剪贴板"));
          }}
        >
          <i className="codicon codicon-copy" aria-hidden />
        </button>
      </div>

      <dl className="xl-approval__meta">
        <div>
          <dt>工作目录</dt>
          <dd className="xl-mono">{request.cwd}</dd>
        </div>
        <div>
          <dt>原因</dt>
          <dd>{request.reason}</dd>
        </div>
      </dl>

      <footer className="xl-approval__footer">
        <Button size="sm" onClick={reject}>
          {auto ? "取消" : "拒绝"}
        </Button>
        {!auto && (
          <Button size="sm" variant="ghost" onClick={() => approve(true)}>
            总是允许
          </Button>
        )}
        <Button size="sm" variant="primary" onClick={() => approve()}>
          {auto ? "立即执行" : "允许一次"}
        </Button>
      </footer>

      <p className="xl-approval__hint">
        {auto ? (
          "未操作将在倒计时结束后自动执行"
        ) : (
          <>
            快捷键：<kbd className="xl-kbd">A</kbd> 允许 ·{" "}
            <kbd className="xl-kbd">R</kbd> 拒绝
          </>
        )}
      </p>
    </div>
  );
}
