import { useUpdateStore } from "../../../stores/updateStore";
import { BrandMark } from "../../ui";

import { Section } from "./Section";

/** 关于：版本信息与凭据安全提示 */
export function AboutSection() {
  const version = useUpdateStore((state) => state.currentVersion);
  return (
    <Section
      title="关于 superShell"
      description="本地优先的 SSH 智能运维工作台。"
    >
      <div className="xl-settings-about-card">
        <BrandMark size={36} />
        <div className="xl-settings-about-meta">
          <span className="xl-settings-about-name">superShell</span>
          <span className="xl-settings-about-version">
            <span className="xl-settings-about-version__dot" aria-hidden />
            v{version}
          </span>
        </div>
      </div>

      <div className="xl-settings-note">
        <p>Copyright 2026 xiaolin All Rights Reserved.</p>
      </div>
    </Section>
  );
}
