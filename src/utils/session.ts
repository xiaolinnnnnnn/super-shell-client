import type { ServerProfile } from "../types/server";
import { useServerStore } from "../stores/serverStore";
import { useTerminalStore } from "../stores/terminalStore";
import { toast } from "../stores/toastStore";

/** 连接编排：服务器状态 + 终端标签的生命周期，都在这里收敛 */
export async function connectToServer(server: ServerProfile): Promise<void> {
  const { setRuntime, runtimes } = useServerStore.getState();

  if (runtimes[server.id]?.status === "connecting") return;

  const existing = useTerminalStore
    .getState()
    .tabs.find((tab) => tab.serverId === server.id && tab.status === "ready");
  if (existing) {
    useTerminalStore.getState().focusTab(existing.id);
    setRuntime(server.id, {
      serverId: server.id,
      status: "connected",
      connectedAt: existing.createdAt,
    });
    return;
  }

  setRuntime(server.id, { serverId: server.id, status: "connecting" });
  const tab = await useTerminalStore.getState().openTab(server);

  if (tab && tab.status === "ready") {
    setRuntime(server.id, {
      serverId: server.id,
      status: "connected",
      connectedAt: tab.createdAt,
    });
    toast.success("已连接", `${server.username}@${server.host}:${server.port}`);
    return;
  }

  setRuntime(server.id, {
    serverId: server.id,
    status: "error",
    errorMessage: tab?.errorMessage ?? "无法建立连接，请检查认证信息",
  });
}

export async function disconnectServer(serverId: string): Promise<void> {
  await useTerminalStore.getState().closeAllForServer(serverId);
  useServerStore.getState().setRuntime(serverId, {
    serverId,
    status: "disconnected",
  });
}
