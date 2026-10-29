import { Badge } from "../../ui";
import { Section } from "./Section";

const ROWS: Array<{ label: string; value: string }> = [
  { label: "版本", value: "0.1.0 · 前端演示版" },
  { label: "桌面外壳", value: "Tauri 2（无边框自绘标题栏）" },
  { label: "界面栈", value: "React 19 · TypeScript · xterm 6" },
  { label: "数据来源", value: "Mock API（浏览器内存）" },
];

/** 关于：版本、栈与一期边界说明 */
export function AboutSection() {
  return (
    <Section
      title="关于 XLSSH"
      description="面向运维场景的 SSH 工作台：终端、AI 助手与服务器管理在同一窗口内协同。"
    >
      <dl className="xl-settings-about">
        {ROWS.map((row) => (
          <div key={row.label} className="xl-settings-about__row">
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
        <div className="xl-settings-about__row">
          <dt>当前阶段</dt>
          <dd>
            <Badge tone="warning">MOCK</Badge> 后端接入 Java Spring
            后，会话持久化与历史回滚将由服务端接管。
          </dd>
        </div>
      </dl>

      <div className="xl-settings-note">
        <i className="codicon codicon-shield" aria-hidden />
        <p>
          演示版本不会发起真实 SSH 连接，也不会把服务器凭据写入本地存储。
        </p>
      </div>
    </Section>
  );
}
