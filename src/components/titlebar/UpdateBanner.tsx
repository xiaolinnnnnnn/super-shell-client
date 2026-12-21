import {
  isUpdateBusy,
  shouldShowUpdateBanner,
  useUpdateStore,
} from "../../stores/updateStore";
import "./UpdateBanner.css";

/** 标题栏常规更新通知：位于「隐藏主侧栏」按钮左侧，点击绿色按钮自动下载安装 */
export function UpdateBanner() {
  const supported = useUpdateStore((state) => state.supported);
  const available = useUpdateStore((state) => state.available);
  const mandatory = useUpdateStore((state) => state.mandatory);
  const phase = useUpdateStore((state) => state.phase);
  const progress = useUpdateStore((state) => state.progress);
  const message = useUpdateStore((state) => state.message);
  const error = useUpdateStore((state) => state.error);
  const startUpdate = useUpdateStore((state) => state.startUpdate);

  if (!shouldShowUpdateBanner({ supported, available, mandatory })) return null;

  const busy = isUpdateBusy(phase);
  const failed = phase === "error" || Boolean(error);

  let text = "当前存在新版本";
  if (phase === "downloading") text = message || `正在下载更新 ${progress}%`;
  else if (phase === "verifying") text = message || "正在校验安装包…";
  else if (phase === "installing") text = message || "正在安装更新，即将重启…";
  else if (failed) text = "更新失败";

  return (
    <div
      className="xl-update-banner"
      role="status"
      aria-live="polite"
      title={failed && error ? error : text}
    >
      <span className="xl-update-banner__text">{text}</span>
      {busy ? (
        <span className="xl-update-banner__progress" aria-hidden>
          <span style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
        </span>
      ) : (
        <button
          type="button"
          className="xl-update-banner__cta"
          onClick={() => void startUpdate()}
        >
          {failed ? "重试" : "立即更新"}
        </button>
      )}
    </div>
  );
}
