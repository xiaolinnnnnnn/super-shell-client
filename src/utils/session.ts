import type { ServerProfile } from "../types/server";
import { api } from "../services/api";
import { useServerStore } from "../stores/serverStore";
import { useTerminalStore } from "../stores/terminalStore";
import { toast } from "../stores/toastStore";
import { userFacingMessage } from "./userMessage";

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

  /* 先建立底层 SSH 连接（HTTP 模式下即 /api/v1/ssh/connect），
   * 失败直接落到错误态，不创建半截终端标签。 */
  try {
    await api.connectServer(server.id);
  } catch (error) {
    const message = userFacingMessage(
      error instanceof Error ? error.message : "",
      "请检查服务器配置或认证信息后重试",
    );
    setRuntime(server.id, {
      serverId: server.id,
      status: "error",
      errorMessage: message,
    });
    toast.error("连接失败", message);
    return;
  }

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
    errorMessage: userFacingMessage(
      tab?.errorMessage,
      "请检查服务器配置或认证信息后重试",
    ),
  });
}

export async function disconnectServer(serverId: string): Promise<void> {
  await useTerminalStore.getState().closeAllForServer(serverId);
  await api.disconnectServer(serverId).catch(() => undefined);
  useServerStore.getState().setRuntime(serverId, {
    serverId,
    status: "disconnected",
  });
}
