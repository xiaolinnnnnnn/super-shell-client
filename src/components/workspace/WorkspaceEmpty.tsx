import type { ReactNode } from "react";

export function WorkspaceEmpty({ children }: { children?: ReactNode }) {
  return (
    <div className="xl-workspace-empty">
      <i className="codicon codicon-terminal xl-workspace-empty__icon" aria-hidden />
      <p className="xl-workspace-empty__title">未连接任何服务器</p>
      <p className="xl-workspace-empty__desc">
        从左侧选择服务器双击连接，或按 Ctrl+Shift+P 打开命令面板
      </p>
      {children && <div className="xl-workspace-empty__actions">{children}</div>}
    </div>
  );
}
