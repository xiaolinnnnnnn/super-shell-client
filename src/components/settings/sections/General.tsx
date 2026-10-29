import { Switch } from "../../ui";
import type { SectionProps } from "../types";
import { Section } from "./Section";

/** 通用：连接行为 + 一期数据来源说明 */
export function GeneralSection({ draft, update }: SectionProps) {
  return (
    <Section title="通用" description="影响启动与连接行为的全局选项。">
      <Switch
        checked={draft.autoReconnect}
        onChange={(autoReconnect) => update({ autoReconnect })}
        label="连接意外中断后自动重连"
        description="仅对当前工作区生效，重连成功后会恢复原终端标签。"
      />

      <div className="xl-settings-note">
        <i className="codicon codicon-info" aria-hidden />
        <p>
          当前为前端演示版本：服务器、会话与终端输出全部来自 Mock
          数据，不会连接或写入任何远程主机。
        </p>
      </div>
    </Section>
  );
}
