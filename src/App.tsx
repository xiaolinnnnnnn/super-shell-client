import { useEffect, useRef, useState } from "react";
import { MotionConfig } from "framer-motion";
import "./index.css";
import { useAuthStore } from "./stores/authStore";
import { useBackendRuntimeStore } from "./stores/backendRuntimeStore";
import { useFrontendBootStore } from "./stores/frontendBootStore";
import { startBackendSync } from "./stores/syncStore";
import { useUiStore } from "./stores/uiStore";
import { useUpdateStore } from "./stores/updateStore";
import { disposeAllTerminals } from "./services/terminal/registry";
import { ToastHost } from "./components/ui";
import { BootScreen } from "./components/BootScreen";
import { UpdateMandatoryModal } from "./components/UpdateMandatoryModal";
import { setUnauthorizedHandler } from "./services/api/http/client";
import { prefersReducedMotion } from "./utils/motion";
import { isTauri } from "./utils/tauriWindow";
import { MainView } from "./views/MainView";
import { AuthView } from "./views/AuthView";
import { UnlockOverlay } from "./views/UnlockOverlay";

function App() {
  const status = useAuthStore((state) => state.status);
  const user = useAuthStore((state) => state.user);
  const restore = useAuthStore((state) => state.restore);
  const apiMode = useUiStore((state) => state.settings.apiMode);
  const apiBaseUrl = useUiStore((state) => state.settings.apiBaseUrl);
  const runtimeBooted = useBackendRuntimeStore((state) => state.booted);
  const startRuntime = useBackendRuntimeStore((state) => state.start);
  const frontendReady = useFrontendBootStore((state) => state.ready);
  const initUpdate = useUpdateStore((state) => state.init);

  /* 登录成功瞬间的「解锁工作台」终端过场（仅从登录页进入时播放） */
  const [unlocking, setUnlocking] = useState(false);
  const prevStatus = useRef(status);
  const authRestored = useRef(false);

  /* 桌面端：先拉起/接入内置 Java 后端，就绪前由启动页接管 */
  useEffect(() => {
    if (isTauri) void startRuntime();
  }, [startRuntime]);

  /* 更新检查与登录态无关：登录页 / 主界面 / 启动页都能收到强制更新通知 */
  useEffect(() => {
    initUpdate();
  }, [initUpdate]);

  /* 首次加载：有本地 token 先向后端校验登录态，未登录渲染登录/注册页。
   * 桌面端必须等内置后端首次就绪后再恢复登录态，避免把本地 token 误判/发到线上。 */
  useEffect(() => {
    if (isTauri && (!frontendReady || !runtimeBooted)) return;
    if (authRestored.current) return;
    authRestored.current = true;
    void restore();
  }, [frontendReady, restore, runtimeBooted]);

  /* 登录态失效（401）统一回到登录页 */
  useEffect(() => {
    setUnauthorizedHandler(() => {
      useAuthStore.getState().clear();
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  /*
   * 登录后启动后端同步监测：首次连接会拉取用户资料 / SSH 配置 / 模型 / 智能体 / 历史会话，
   * 后端未启动时自动重试探测，恢复后全量对齐；在线期间按分域指纹热更新。
   */
  useEffect(() => {
    if (status !== "authed") return;
    return startBackendSync();
  }, [status, apiMode, apiBaseUrl]);

  useEffect(() => {
    const previous = prevStatus.current;
    prevStatus.current = status;
    if (status === "authed" && previous === "guest" && !prefersReducedMotion()) {
      setUnlocking(true);
      const timer = window.setTimeout(() => setUnlocking(false), 1220);
      return () => window.clearTimeout(timer);
    }
    return undefined;
  }, [status]);

  /* 应用卸载 / HMR 重载时释放 WebGL 上下文，避免开发期句柄泄漏 */
  useEffect(() => () => disposeAllTerminals(), []);

  /*
   * 兜底门禁：桌面端需等前端初始化与内置后端就绪；进入主流程后若仍在校验本地登录态，
   * 继续沿用启动页展示登录态恢复进度，避免已登录用户先看到登录/注册页闪过。
   * 注意后端未就绪时仍走启动阶段进度，不能被登录态恢复分支提前覆盖。
   */
  const bootPending = isTauri && (!frontendReady || !runtimeBooted);
  const restoringSession = !bootPending && status === "checking";
  if (bootPending || restoringSession) {
    return (
      <MotionConfig reducedMotion="user">
        <BootScreen restoring={restoringSession} />
        <UpdateMandatoryModal />
        <ToastHost />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      {status === "authed" ? <MainView /> : <AuthView />}
      {unlocking && status === "authed" && <UnlockOverlay nickname={user?.nickname} />}
      <UpdateMandatoryModal />
      <ToastHost />
    </MotionConfig>
  );
}

export default App;
