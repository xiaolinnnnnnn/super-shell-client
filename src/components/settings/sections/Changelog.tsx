import { useUpdateStore } from "../../../stores/updateStore";
import { Section } from "./Section";
import "./Changelog.css";

function formatReleaseDate(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

/** 设置 · 更新日志：展示当前版本与官网发布的各版本更新内容 */
export function ChangelogSection() {
  const currentVersion = useUpdateStore((state) => state.currentVersion);
  const changelog = useUpdateStore((state) => state.changelog);

  return (
    <Section
      title="更新日志"
      description="记录 superShell 各版本的版本号与更新内容。"
    >
      <div className="xl-changelog">
        <div className="xl-changelog__current">
          <span className="xl-changelog__current-label">当前版本</span>
          <span className="xl-changelog__version">v{currentVersion}</span>
        </div>

        {changelog.length === 0 ? (
          <p className="xl-changelog__empty">暂无更新日志记录</p>
        ) : (
          <ol className="xl-changelog__list">
            {changelog.map((release) => {
              const isCurrent = release.version === currentVersion;
              return (
                <li className="xl-changelog__item" key={release.version}>
                  <div className="xl-changelog__head">
                    <span className="xl-changelog__version">v{release.version}</span>
                    {isCurrent && (
                      <span className="xl-changelog__badge xl-changelog__badge--current">
                        当前版本
                      </span>
                    )}
                    {release.mandatory && (
                      <span className="xl-changelog__badge xl-changelog__badge--mandatory">
                        重大改动 · 强制更新
                      </span>
                    )}
                    {release.publishedAt && (
                      <span className="xl-changelog__date">
                        {formatReleaseDate(release.publishedAt)}
                      </span>
                    )}
                  </div>
                  {release.notes.length > 0 ? (
                    <ul className="xl-changelog__notes">
                      {release.notes.map((note, index) => (
                        <li key={`${release.version}-${index}-${note}`}>{note}</li>
                      ))}
                    </ul>
                  ) : (
                    <p className="xl-changelog__empty-notes">暂无更新说明</p>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </Section>
  );
}
