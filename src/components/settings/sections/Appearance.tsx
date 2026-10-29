import type { ThemeName } from "../../../stores/uiStore";
import { cn } from "../../../utils/cn";
import type { SectionProps } from "../types";
import { Section } from "./Section";

const THEMES: Array<{ id: ThemeName; label: string; hint: string }> = [
  { id: "dark-modern", label: "Dark Modern", hint: "深色 · 默认" },
  { id: "light-modern", label: "Light Modern", hint: "浅色 · 高亮环境" },
];

/** 外观：主题即时预览（取消时由对话框回滚） */
export function AppearanceSection({ draft, update }: SectionProps) {
  return (
    <Section
      title="外观"
      description="主题切换立即预览；点击「取消」会恢复到打开设置前的主题。"
    >
      <div
        className="xl-settings-themes"
        role="radiogroup"
        aria-label="配色主题"
      >
        {THEMES.map((item) => {
          const checked = draft.theme === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={checked}
              data-demo-theme={item.id}
              className={cn("xl-settings-theme", checked && "is-checked")}
              onClick={() => update({ theme: item.id })}
            >
              <span className="xl-settings-theme__preview" aria-hidden>
                <span className="xl-settings-theme__rail">
                  <span className="xl-settings-theme__rail-dot is-active" />
                  <span className="xl-settings-theme__rail-dot" />
                  <span className="xl-settings-theme__rail-dot" />
                </span>
                <span className="xl-settings-theme__pane">
                  <span className="xl-settings-theme__line is-accent" />
                  <span className="xl-settings-theme__line" />
                  <span className="xl-settings-theme__line is-short" />
                </span>
              </span>
              <span className="xl-settings-theme__meta">
                <span className="xl-settings-theme__label">
                  {item.label}
                  {checked && (
                    <i className="codicon codicon-check" aria-hidden />
                  )}
                </span>
                <span className="xl-settings-theme__hint">{item.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      <p className="xl-settings-hint">
        终端配色、原生控件外观与滚动条会随主题同步切换。
      </p>
    </Section>
  );
}
