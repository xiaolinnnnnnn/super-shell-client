import { BrandMark } from "../components/ui";
import "./UnlockOverlay.css";

/** 登录成功后短暂停留的「进入工作台」过场 */
export function UnlockOverlay({ nickname }: { nickname?: string }) {
  const displayName = nickname?.trim() || "朋友";
  return (
    <div className="xa-unlock" role="status" aria-live="polite">
      <div className="xa-unlock__panel">
        <p className="xa-unlock__line xa-unlock__line--brand">
          <BrandMark size={18} />
          <span>superShell</span>
        </p>
        <p className="xa-unlock__line xa-unlock__line--cmd">
          <span className="xa-unlock__prompt">➜</span>
          正在进入工作台
        </p>
        <p className="xa-unlock__line xa-unlock__welcome" style={{ animationDelay: "360ms" }}>
          欢迎回来，{displayName}
        </p>
        <div className="xa-unlock__bar" aria-hidden>
          <span />
        </div>
      </div>
    </div>
  );
}
