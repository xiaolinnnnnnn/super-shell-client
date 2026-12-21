import {
  Input,
  Segmented,
  Select,
  Switch,
  type SegmentedOption,
  type SelectOption,
} from "../../ui";
import type { SectionProps } from "../types";
import { Row, Section } from "./Section";
import { TERMINAL_THEMES, terminalThemeSwatch } from "../../../services/terminal/terminalThemes";
import { cn } from "../../../utils/cn";
import { TERMINAL_FONT_FAMILY } from "../../../utils/fonts";


const CURSOR_STYLES: SegmentedOption[] = [
  { value: "block", label: "方块" },
  { value: "bar", label: "竖线" },
  { value: "underline", label: "下划线" },
];

const RIGHT_CLICK: SelectOption[] = [
  { value: "context", label: "显示菜单" },
  { value: "paste", label: "直接粘贴" },
  { value: "selectWord", label: "选中单词并显示菜单" },
];

const RENDERERS: SegmentedOption[] = [
  { value: "webgl", label: "高性能（推荐）" },
  { value: "dom", label: "兼容模式" },
];

const BELLS: SelectOption[] = [
  { value: "none", label: "关闭" },
  { value: "visual", label: "视觉闪烁" },
  { value: "sound", label: "提示音" },
];

/** 终端：外观、交互、配色，全部即时生效（设置保存后热更新，不重建实例） */
export function TerminalSection({ draft, updateSettings }: SectionProps) {
  const settings = draft.settings;

  return (
    <>
      <Section title="字体与光标">
        <Row label="字号">
          <Input
            type="number"
            min={6}
            max={100}
            value={settings.terminalFontSize}
            aria-label="终端字号"
            onChange={(event) =>
              updateSettings({ terminalFontSize: Number(event.target.value) })
            }
          />
        </Row>

        <Row label="行高">
          <Input
            type="number"
            min={0}
            max={5}
            step={0.1}
            value={settings.terminalLineHeight}
            aria-label="终端行高"
            onChange={(event) =>
              updateSettings({ terminalLineHeight: Number(event.target.value) })
            }
          />
        </Row>

        <Row label="字间距">
          <Input
            type="number"
            min={-5}
            max={10}
            value={settings.terminalLetterSpacing}
            aria-label="终端字间距"
            onChange={(event) =>
              updateSettings({
                terminalLetterSpacing: Number(event.target.value),
              })
            }
          />
        </Row>

        <Row label="光标">
          <div className="xl-settings-inline">
            <Segmented
              value={settings.cursorStyle}
              options={CURSOR_STYLES}
              onChange={(value) =>
                updateSettings({
                  cursorStyle: value as typeof settings.cursorStyle,
                })
              }
              ariaLabel="光标样式"
              size="sm"
            />
            <Switch
              checked={settings.cursorBlink}
              onChange={(cursorBlink) => updateSettings({ cursorBlink })}
              label="闪烁"
            />
          </div>
        </Row>

        <Row label="渲染模式" hint="切换后对新终端生效">
          <Segmented
            value={settings.rendererType === "canvas" ? "dom" : settings.rendererType}
            options={RENDERERS}
            onChange={(value) =>
              updateSettings({
                rendererType: value as typeof settings.rendererType,
              })
            }
            ariaLabel="终端渲染模式"
            size="sm"
          />
        </Row>
      </Section>

      <Section title="配色方案">
        <div className="xl-settings-swatches" role="radiogroup" aria-label="终端配色方案">
          {TERMINAL_THEMES.map((theme) => {
            const colors = terminalThemeSwatch(theme.id, draft.theme);
            const active = settings.terminalTheme === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                role="radio"
                aria-checked={active}
                className={cn("xl-settings-swatch", active && "is-selected")}
                onClick={() => updateSettings({ terminalTheme: theme.id })}
              >
                <span
                  className="xl-settings-swatch__preview"
                  style={{ backgroundColor: colors[0], color: colors[1] }}
                >
                  <span style={{ color: colors[2] }}>$</span> ls -la
                  <span className="xl-settings-swatch__blocks">
                    {colors.slice(2).map((color, index) => (
                      <i key={index} style={{ backgroundColor: color }} />
                    ))}
                  </span>
                </span>
                <span className="xl-settings-swatch__name">{theme.name}</span>
              </button>
            );
          })}
        </div>
      </Section>

      <Section title="交互">
        <Switch
          checked={settings.copyOnSelect}
          onChange={(copyOnSelect) => updateSettings({ copyOnSelect })}
          label="选中即复制"
        />
        <Row label="右键行为">
          <Select
            value={settings.rightClickBehavior}
            options={RIGHT_CLICK}
            onChange={(value) =>
              updateSettings({
                rightClickBehavior: value as typeof settings.rightClickBehavior,
              })
            }
            ariaLabel="右键行为"
            size="sm"
          />
        </Row>
        <Switch
          checked={settings.confirmMultilinePaste}
          onChange={(confirmMultilinePaste) =>
            updateSettings({ confirmMultilinePaste })
          }
          label="粘贴多行内容前确认"
        />
        <Switch
          checked={settings.smoothScroll}
          onChange={(smoothScroll) => updateSettings({ smoothScroll })}
          label="平滑滚动"
        />
        <Row label="回滚缓冲" hint="0 表示不保留">
          <Input
            type="number"
            min={0}
            max={100000}
            step={500}
            value={settings.scrollback}
            aria-label="回滚缓冲行数"
            onChange={(event) =>
              updateSettings({ scrollback: Number(event.target.value) })
            }
          />
        </Row>
        <Row label="响铃">
          <Select
            value={settings.bellStyle}
            options={BELLS}
            onChange={(value) =>
              updateSettings({ bellStyle: value as typeof settings.bellStyle })
            }
            ariaLabel="终端响铃"
            size="sm"
          />
        </Row>
      </Section>

      <div
        className="xl-settings-terminal-preview"
        style={{
          fontFamily: TERMINAL_FONT_FAMILY,
          fontSize: `${settings.terminalFontSize}px`,
          lineHeight: settings.terminalLineHeight,
          letterSpacing: `${settings.terminalLetterSpacing}px`,
          backgroundColor: terminalThemeSwatch(settings.terminalTheme, draft.theme)[0],
          color: terminalThemeSwatch(settings.terminalTheme, draft.theme)[1],
        }}
        aria-label="终端字体预览"
      >
        <div>
          <span className="xl-settings-terminal-preview__prompt">ops@prod-web-01</span>
          <span className="xl-settings-terminal-preview__path">:~$</span>{" "}
          systemctl status nginx
        </div>
        <div className="xl-settings-terminal-preview__ok">
          ● nginx.service - A high performance web server
        </div>
        <div className="xl-settings-terminal-preview__dim">
          Active: active (running) since Tue 2026-10-27 09:12:04 CST
        </div>
      </div>
    </>
  );
}
