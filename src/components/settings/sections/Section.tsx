import type { ReactNode } from "react";

interface SectionProps {
  title: string;
  description?: string;
  children: ReactNode;
}

/** 设置分区骨架：标题 + 说明 + 内容 */
export function Section({ title, description, children }: SectionProps) {
  return (
    <section className="xl-settings-section" aria-label={title}>
      <header className="xl-settings-section__header">
        <h3 className="xl-settings-section__title">{title}</h3>
        {description && (
          <p className="xl-settings-section__desc">{description}</p>
        )}
      </header>
      <div className="xl-settings-section__body">{children}</div>
    </section>
  );
}

interface RowProps {
  label: string;
  hint?: string;
  children: ReactNode;
}

/** 设置行：左侧文案 + 右侧控件 */
export function Row({ label, hint, children }: RowProps) {
  return (
    <div className="xl-settings-row">
      <div className="xl-settings-row__text">
        <span className="xl-settings-row__label">{label}</span>
        {hint && <span className="xl-settings-row__hint">{hint}</span>}
      </div>
      <div className="xl-settings-row__control">{children}</div>
    </div>
  );
}
