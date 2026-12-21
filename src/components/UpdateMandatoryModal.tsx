import { useEffect, useRef } from "react";
import {
  isUpdateBusy,
  shouldShowMandatoryModal,
  useUpdateStore,
} from "../stores/updateStore";
import { Button, Icon } from "./ui";
import "./UpdateMandatoryModal.css";

/** 重大改动强制更新弹窗：登录页与主界面均覆盖展示，不可通过遮罩 / Esc 关闭 */
export function UpdateMandatoryModal() {
  const supported = useUpdateStore((state) => state.supported);
  const available = useUpdateStore((state) => state.available);
  const mandatory = useUpdateStore((state) => state.mandatory);
  const currentVersion = useUpdateStore((state) => state.currentVersion);
  const latestVersion = useUpdateStore((state) => state.latestVersion);
  const notes = useUpdateStore((state) => state.notes);
  const phase = useUpdateStore((state) => state.phase);
  const progress = useUpdateStore((state) => state.progress);
  const message = useUpdateStore((state) => state.message);
  const error = useUpdateStore((state) => state.error);
  const startUpdate = useUpdateStore((state) => state.startUpdate);
  const quitAndExit = useUpdateStore((state) => state.quitAndExit);
  const dialogRef = useRef<HTMLDivElement>(null);

  const open = shouldShowMandatoryModal({ supported, available, mandatory });

  useEffect(() => {
    if (open) dialogRef.current?.focus();
  }, [open]);

  if (!open) return null;

  const busy = isUpdateBusy(phase);
  const failed = phase === "error" || Boolean(error);

  return (
    <div className="xl-backdrop xl-update-mandatory-backdrop">
      <div
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="xl-update-mandatory-title"
        aria-describedby="xl-update-mandatory-desc"
        tabIndex={-1}
        className="xl-dialog xl-update-mandatory"
      >
        <div className="xl-update-mandatory__head">
          <span className="xl-update-mandatory__icon" aria-hidden>
            <Icon name="warning" />
          </span>
          <div className="xl-update-mandatory__heading">
            <h2 id="xl-update-mandatory-title" className="xl-update-mandatory__title">
              当前版本过低，存在重大改动，请立即更新
            </h2>
            <p id="xl-update-mandatory-desc" className="xl-update-mandatory__desc">
              当前版本 v{currentVersion}
              {latestVersion ? ` · 最新版本 v${latestVersion}` : ""}
            </p>
          </div>
        </div>

        {notes.length > 0 && (
          <ul className="xl-update-mandatory__notes">
            {notes.map((note, index) => (
              <li key={`${index}-${note}`}>{note}</li>
            ))}
          </ul>
        )}

        {busy && (
          <div className="xl-update-mandatory__progress" role="status" aria-live="polite">
            <div className="xl-update-mandatory__progress-track" aria-hidden>
              <span style={{ width: `${Math.min(100, Math.max(0, progress))}%` }} />
            </div>
            <span className="xl-update-mandatory__progress-text">
              {message || "正在准备更新…"}
            </span>
          </div>
        )}

        {failed && !busy && (
          <p className="xl-update-mandatory__error" role="alert">
            {error || "更新失败，请重试"}
          </p>
        )}

        <div className="xl-update-mandatory__footer">
          <Button onClick={() => void quitAndExit()} disabled={busy}>
            不用了
          </Button>
          <Button variant="primary" onClick={() => void startUpdate()} loading={busy}>
            好的
          </Button>
        </div>
      </div>
    </div>
  );
}
