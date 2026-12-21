/**
 * 终端等宽字体（硬编码，唯一事实来源）。
 *
 * <p>终端区域固定使用这一份纯等宽字体栈，不读取用户设置、也不随界面字体变化。
 * 顺序：macOS 优先系统自带的 SF Mono / Menlo，Windows 落到 Cascadia Mono / Consolas；
 * 末尾保留中文回退（苹方 → 随应用打包的思源黑体 → 微软雅黑），避免中文缺字。
 *
 * <p>注意：不要把比例字体（如 Inter / Inter Variable）放进这个栈——xterm 按等宽网格排版，
 * 落到比例字体时字符间距会被拉散，终端文本会变得很松散难看。
 */
export const TERMINAL_FONT_FAMILY =
  '"SF Mono", Menlo, Monaco, "Cascadia Mono", Consolas, "Courier New", "PingFang SC", "Noto Sans SC Variable", "Noto Sans SC", "Microsoft YaHei", monospace';
