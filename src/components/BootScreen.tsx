import { BrandMark, Button } from "./ui";
import { TitleBar } from "./titlebar/TitleBar";
import { useBackendRuntimeStore } from "../stores/backendRuntimeStore";
import { useFrontendBootStore } from "../stores/frontendBootStore";
import { useSessionRestoreStore } from "../stores/sessionRestoreStore";
import { cn } from "../utils/cn";
import "./BootScreen.css";

/** 前端初始化 0~18%，内置后端启动 18~80%，登录态恢复占尾段 80~100% */
const FRONTEND_PROGRESS_SHARE = 18;
const BACKEND_PROGRESS_SHARE = 62;
const BACKEND_COMPLETE_PROGRESS = FRONTEND_PROGRESS_SHARE + BACKEND_PROGRESS_SHARE;

/** 桌面版启动页：无边框极简布局，仅展示 Logo、品牌名、真实进度条与当前阶段文字 */
export function BootScreen({ restoring = false }: { restoring?: boolean }) {
  const status = useBackendRuntimeStore((state) => state.status);
  const error = useBackendRuntimeStore((state) => state.error);
  const retry = useBackendRuntimeStore((state) => state.retry);

  const frontendReady = useFrontendBootStore((state) => state.ready);
  const frontendProgress = useFrontendBootStore((state) => state.progress);
  const frontendMessage = useFrontendBootStore((state) => state.message);
  const restoreProgress = useSessionRestoreStore((state) => state.progress);
  const restoreMessage = useSessionRestoreStore((state) => state.message);

  const failed = !restoring && (Boolean(error) || status.stage === "error" || status.stage === "stopped");
  const backendReady = status.ready || status.stage === "ready";
  const backendProgress = Math.max(0, Math.min(100, status.progress ?? 0));

  let progress: number;
  let stageText: string;
  if (!frontendReady) {
    /* 桌面端启动最前端阶段：本地缓存与状态恢复 */
    progress = frontendProgress;
    stageText = frontendMessage || "正在初始化前端…";
  } else if (restoring) {
    /* 登录态恢复只在前端/后端启动完成后进入（App 已门禁）；浏览器模式下也走这里 */
    progress = Math.min(
      99,
      BACKEND_COMPLETE_PROGRESS + Math.round(restoreProgress * 0.19),
    );
    stageText = restoreMessage || "正在读取本地登录状态…";
  } else if (failed) {
    progress = 100;
    stageText = error || status.stageMessage || "本地服务启动失败";
  } else if (!backendReady) {
    /* 内置后端真实里程碑：检查环境 → 数据目录 → 端口 → 启动 → 数据库 → Web → 智能服务 → 健康检查 */
    progress = Math.min(
      BACKEND_COMPLETE_PROGRESS - 1,
      FRONTEND_PROGRESS_SHARE + Math.round(backendProgress * (BACKEND_PROGRESS_SHARE / 100)),
    );
    stageText = status.stageMessage || "正在加载本地服务…";
  } else {
    progress = 100;
    stageText = status.stageMessage || "本地服务已就绪";
  }

  return (
    <div className="xl-boot">
      <TitleBar variant="minimal" />
      <main className="xl-boot__main" aria-live="polite">
        <div className="xl-boot__brand">
          <BrandMark size={88} className="xl-boot__logo" />
          <h1 className="xl-boot__title">superShell</h1>
        </div>

        <div
          className={cn(
            "xl-boot__progress",
            failed && "is-error",
            !failed && progress < 100 && "is-running",
          )}
          role={failed ? undefined : "progressbar"}
          aria-label={failed ? undefined : "启动进度"}
          aria-valuemin={failed ? undefined : 0}
          aria-valuemax={failed ? undefined : 100}
          aria-valuenow={failed ? undefined : progress}
          aria-hidden={failed || undefined}
        >
          <span className="xl-boot__progress-bar" style={{ width: `${progress}%` }} />
        </div>

        <p className={cn("xl-boot__status", failed && "is-error")} role="status">
          {stageText}
        </p>

        {failed && status.logPath && (
          <p className="xl-boot__logpath" title={status.logPath}>
            日志：{status.logPath}
          </p>
        )}

        {failed && (
          <div className="xl-boot__actions">
            <Button variant="primary" icon="refresh" onClick={() => void retry()}>
              重试启动
            </Button>
          </div>
        )}
      </main>
    </div>
  );
}
