import type { MouseEvent } from "react";
import { Icon } from "../ui/Icon";

import type { ServerProfile, ServerRuntime } from "../../types/server";
import { cn } from "../../utils/cn";
import { StatusDot } from "../ui";

interface ServerListItemProps {
  server: ServerProfile;
  runtime?: ServerRuntime;
  selected: boolean;
  onSelect: () => void;
  onConnect: () => void;
  onEdit: () => void;
  onContextMenu: (event: MouseEvent) => void;
  onMore: (event: MouseEvent<HTMLButtonElement>) => void;
}

const STATUS_LABEL: Record<string, string> = {
  idle: "未连接",
  connecting: "连接中",
  connected: "已连接",
  disconnected: "已断开",
  error: "连接失败",
};

export function ServerListItem({
  server,
  runtime,
  selected,
  onSelect,
  onConnect,
  onEdit,
  onContextMenu,
  onMore,
}: ServerListItemProps) {
  const status = runtime?.status ?? "idle";

  return (
    <div
      role="option"
      aria-selected={selected}
      tabIndex={0}
      title={status === "error" ? "连接失败，双击可重试" : undefined}
      className={cn(
        "xl-server-row",
        selected && "is-selected",
        status === "connected" && "is-connected",
        status === "error" && "is-error",
      )}
      onClick={onSelect}
      onDoubleClick={onConnect}
      onContextMenu={onContextMenu}
      onKeyDown={(event) => {
        if (event.key === "Enter") {
          event.preventDefault();
          onConnect();
        } else if (event.key === "F2") {
          event.preventDefault();
          onEdit();
        }
      }}
    >
      <span
        className="xl-server-row__color"
        style={{ backgroundColor: server.color }}
        aria-hidden
      />
      <div className="xl-server-row__main">
        <div className="xl-server-row__line">
          <span
            className="xl-server-row__name xl-ellipsis"
            title={server.name}
          >
            {server.name}
          </span>
          <StatusDot status={status} label={STATUS_LABEL[status]} />
          <button
            type="button"
            className="xl-server-row__more"
            aria-label={`${server.name} 更多操作`}
            onClick={(event) => {
              event.stopPropagation();
              onMore(event);
            }}
          >
            <Icon name="ellipsis" aria-hidden />
          </button>
        </div>
        <div className="xl-server-row__line">
          <span
            className="xl-server-row__addr xl-ellipsis xl-mono"
            title={`${server.username}@${server.host}:${server.port}`}
          >
            {server.username}@{server.host}:{server.port}
          </span>
          {status === "connected" && runtime?.latencyMs !== undefined && (
            <span className="xl-server-row__latency xl-mono">
              {runtime.latencyMs}ms
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
