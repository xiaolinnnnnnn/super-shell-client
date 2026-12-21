import type { ReactNode } from "react";
import { BrandMark } from "../ui";

export function WorkspaceEmpty({ children }: { children?: ReactNode }) {
  return (
    <div className="xl-workspace-empty">
      <BrandMark size={56} className="xl-workspace-empty__brand" />
      <p className="xl-workspace-empty__title">未连接任何服务器</p>
      <p className="xl-workspace-empty__desc">
        从左侧选择服务器双击连接，或按 Ctrl+K 打开命令面板
      </p>
      {children && <div className="xl-workspace-empty__actions">{children}</div>}
    </div>
  );
}
