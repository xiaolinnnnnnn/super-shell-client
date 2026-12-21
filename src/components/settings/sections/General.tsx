import { Input, Switch } from "../../ui";

import type { SectionProps } from "../types";
import { Row } from "./Section";

/** 通用：重连与登录后执行 */
export function GeneralSection({ draft, updateSettings }: SectionProps) {
  const settings = draft.settings;

  return (
    <div className="xl-settings-general">
      <Switch
        checked={settings.autoReconnect}
        onChange={(autoReconnect) => updateSettings({ autoReconnect })}
        label="连接意外中断后自动重连"
        description="断线后自动恢复连接。"
      />
      <Row label="登录后执行" hint="打开终端后自动发送，留空不发送。">
        <Input
          value={settings.startupCommand}
          placeholder="例如 cd /var/www && ll"
          aria-label="登录后执行命令"
          onChange={(event) =>
            updateSettings({ startupCommand: event.target.value })
          }
        />
      </Row>
    </div>
  );
}
