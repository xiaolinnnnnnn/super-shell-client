import { Select, type SelectOption } from "../../ui";
import type { SectionProps } from "../types";
import { Row, Section } from "./Section";

const FONT_SIZES = [12, 13, 14, 15, 16];

const FONT_FAMILIES: SelectOption[] = [
  { value: "Cascadia Mono", label: "Cascadia Mono" },
  { value: "Consolas", label: "Consolas" },
  { value: "JetBrains Mono", label: "JetBrains Mono" },
  { value: "Fira Code", label: "Fira Code" },
  { value: "monospace", label: "系统等宽字体" },
];

/** 终端：字号与字体，附带实时预览 */
export function TerminalSection({ draft, update }: SectionProps) {
  return (
    <Section title="终端" description="仅影响新渲染的字符；已打开的会话立即生效。">
      <Row label="字号" hint="12 – 16 px">
        <Select
          value={String(draft.terminalFontSize)}
          options={FONT_SIZES.map((size) => ({
            value: String(size),
            label: `${size} px`,
          }))}
          onChange={(value) => update({ terminalFontSize: Number(value) })}
          ariaLabel="终端字号"
          size="sm"
        />
      </Row>

      <Row label="字体" hint="需系统已安装所选等宽字体">
        <Select
          value={draft.terminalFontFamily}
          options={FONT_FAMILIES}
          onChange={(terminalFontFamily) => update({ terminalFontFamily })}
          ariaLabel="终端字体"
          size="sm"
        />
      </Row>

      <div
        className="xl-settings-terminal-preview"
        style={{
          fontFamily: `"${draft.terminalFontFamily}", var(--xl-font-mono)`,
          fontSize: `${draft.terminalFontSize}px`,
        }}
        aria-label="终端字体预览"
      >
        <div>
          <span className="xl-settings-terminal-preview__prompt">
            ops@prod-web-01
          </span>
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
    </Section>
  );
}
