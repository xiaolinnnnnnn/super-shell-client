/**
 * 命令面板的模糊匹配与高亮区间（VS Code `Filters` / `scoreItem` 的轻量等价实现）。
 *
 * 打分规则保持与面板原有行为一致：直接子串命中按出现位置给高分，否则退化为
 * 顺序子序列命中；-1 表示不匹配。区间用于把命中字符渲染成高亮（VS Code
 * quickInputList.focusHighlightForeground）。
 */

/** 命令面板的命令模式前缀（VS Code CommandsQuickAccessProvider.PREFIX） */
const COMMAND_PREFIX = ">";

/** 去掉 `>` 前缀与首尾空白，得到真正参与匹配的关键字 */
export function stripQueryPrefix(query: string): string {
  const trimmed = query.trim();
  return trimmed.startsWith(COMMAND_PREFIX)
    ? trimmed.slice(COMMAND_PREFIX.length).trim()
    : trimmed;
}

export function fuzzyScore(text: string, query: string): number {
  if (!query) return 1;
  const target = text.toLowerCase();
  const needle = query.toLowerCase();
  const direct = target.indexOf(needle);
  if (direct >= 0) return 1000 - direct;

  let cursor = 0;
  let score = 0;
  let streak = 0;
  for (const char of needle) {
    const at = target.indexOf(char, cursor);
    if (at < 0) return -1;
    streak = at === cursor ? streak + 1 : 0;
    score += 10 + streak - Math.min(6, at - cursor);
    cursor = at + 1;
  }
  return score;
}

/** `[start, end)` 左闭右开，便于直接切片 */
export interface MatchRange {
  start: number;
  end: number;
}

/** 命中区间：直接命中取整段，子序列命中取每个字符并合并相邻项 */
export function matchRanges(text: string, query: string): MatchRange[] {
  if (!query) return [];
  const target = text.toLowerCase();
  const needle = query.toLowerCase();

  const direct = target.indexOf(needle);
  if (direct >= 0) {
    return [{ start: direct, end: direct + needle.length }];
  }

  const ranges: MatchRange[] = [];
  let cursor = 0;
  for (const char of needle) {
    const at = target.indexOf(char, cursor);
    if (at < 0) return [];
    const last = ranges[ranges.length - 1];
    if (last && last.end === at) last.end = at + 1;
    else ranges.push({ start: at, end: at + 1 });
    cursor = at + 1;
  }
  return ranges;
}
