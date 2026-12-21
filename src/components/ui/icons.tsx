/**
 * 自绘图标：codicon 没有可用字形时补位。
 *
 * <p>统一放在这里，保证同一语义在多个菜单里用的是**同一个图形**
 * （例如「全选」在终端内容区右键与输入框右键必须长得一样）。
 */

/**
 * 「全选」：虚线框 + 内部实心块。
 *
 * <p>codicon 的 `selection` / `list-selection` 共用同一个码点（≡ 三条横线），
 * 读起来像"列表"，不像"全选"；`select-all` 这个字形在 0.0.46 里根本不存在
 * （渲染为空白）。所以两个菜单统一改用这个 14×14 的 SVG。
 */
export function SelectAllIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" focusable="false">
      <rect
        x="2.2"
        y="2.2"
        width="11.6"
        height="11.6"
        rx="1.6"
        stroke="currentColor"
        strokeWidth="1.1"
        strokeDasharray="2.2 1.8"
      />
      <rect
        x="5.3"
        y="5.3"
        width="5.4"
        height="5.4"
        rx="0.8"
        fill="currentColor"
      />
    </svg>
  );
}
