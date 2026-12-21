/**
 * 连续圆角（squircle）几何工具。
 *
 * <p>用超椭圆 |x/a|^n + |y/b|^n = 1（n ≈ 5）近似 Apple 的连续曲率圆角：
 * 相比普通 border-radius 的圆弧，曲率在直边与圆角交界处是连续的，视觉上更「顺」。
 * 这里输出的是 SVG path 的 d 字符串，供 <Squircle> 生成 clip-path / mask 使用；
 * 小尺寸元素仍然用 border-radius token，不启用 mask。
 */

export interface SquircleOptions {
  /** 超椭圆指数，默认 5（4–5 之间视觉最接近连续圆角） */
  exponent?: number;
  /** 每个圆角的分段数，越大越平滑，默认 10 */
  segments?: number;
}

/**
 * 生成一个连续圆角矩形的 SVG path。
 *
 * @param width  宽（px）
 * @param height 高（px）
 * @param radius 圆角半径（px），会被夹到 min(width, height) / 2
 */
export function squirclePath(
  width: number,
  height: number,
  radius: number,
  options: SquircleOptions = {},
): string {
  const w = Math.max(0, width);
  const h = Math.max(0, height);
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const n = options.exponent ?? 5;
  const steps = Math.max(3, options.segments ?? 10);

  if (w === 0 || h === 0) return "";
  if (r === 0) return `M0 0 H${w} V${h} H0 Z`;

  /** 四分之一超椭圆上的点：t ∈ [0, π/2] */
  const cornerPoint = (cx: number, cy: number, sx: number, sy: number, t: number) => {
    const cos = Math.cos(t);
    const sin = Math.sin(t);
    const x = Math.pow(cos, 2 / n) * r * sx;
    const y = Math.pow(sin, 2 / n) * r * sy;
    return `${round(cx + x)} ${round(cy + y)}`;
  };

  const parts: string[] = [];
  // 顶边 → 右上角
  parts.push(`M${round(r)} 0`);
  parts.push(`H${round(w - r)}`);
  for (let i = 1; i <= steps; i += 1) {
    const t = (Math.PI / 2) * (i / steps);
    parts.push(`L${cornerPoint(w - r, r, 1, -1, t)}`);
  }
  // 右边 → 右下角
  parts.push(`V${round(h - r)}`);
  for (let i = 1; i <= steps; i += 1) {
    const t = (Math.PI / 2) * (i / steps);
    parts.push(`L${cornerPoint(w - r, h - r, 1, 1, t)}`);
  }
  // 底边 → 左下角
  parts.push(`H${round(r)}`);
  for (let i = 1; i <= steps; i += 1) {
    const t = (Math.PI / 2) * (i / steps);
    parts.push(`L${cornerPoint(r, h - r, -1, 1, t)}`);
  }
  // 左边 → 左上角
  parts.push(`V${round(r)}`);
  for (let i = 1; i <= steps; i += 1) {
    const t = (Math.PI / 2) * (i / steps);
    parts.push(`L${cornerPoint(r, r, -1, -1, t)}`);
  }
  parts.push("Z");
  return parts.join(" ");
}

/**
 * 同心圆角：内层圆角 = 外层圆角 − 内边距，最小 0。
 *
 * <p>嵌套卡片必须满足这个关系，否则内外圆角不同心，视觉上会「打架」。
 */
export function concentricRadius(outerRadius: number, padding: number): number {
  return Math.max(0, outerRadius - padding);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
