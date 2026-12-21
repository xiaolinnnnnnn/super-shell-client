import { useEffect, useRef } from "react";

export type AcidFluidProps = {
  /** 浅色主题：使用明亮柔和的粉彩流体，保证深色文字可读 */
  light?: boolean;
  className?: string;
};

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform vec2 uRes;
uniform float uTime;
uniform float uLight;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float noise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 0.0)), hash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(hash(i + vec3(0.0, 0.0, 1.0)), hash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(hash(i + vec3(0.0, 1.0, 1.0)), hash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z);
}

float fbm(vec3 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 3; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec3(1.7, 2.1, 0.9);
    a *= 0.5;
  }
  return v;
}

/* RGB 酸性色板：蓝 → 绿 → 黄 → 红 循环 */
vec3 acid(float t) {
  t = fract(t);
  vec3 blue = vec3(0.20, 0.36, 0.96);
  vec3 green = vec3(0.22, 0.78, 0.46);
  vec3 yellow = vec3(0.96, 0.84, 0.30);
  vec3 red = vec3(0.94, 0.30, 0.30);
  if (t < 0.25) return mix(blue, green, smoothstep(0.0, 0.25, t));
  if (t < 0.5) return mix(green, yellow, smoothstep(0.25, 0.5, t));
  if (t < 0.75) return mix(yellow, red, smoothstep(0.5, 0.75, t));
  return mix(red, blue, smoothstep(0.75, 1.0, t));
}

void main() {
  float t = uTime;
  float aspect = uRes.x / uRes.y;
  vec2 uv = vec2(gl_FragCoord.x / uRes.x, 1.0 - gl_FragCoord.y / uRes.y);

  // 呼吸：整体缓慢缩放，同时亮度随之起伏
  float breathe = 0.5 + 0.5 * sin(t * 0.24);
  float zoom = 1.0 + 0.075 * sin(t * 0.22);
  vec2 p = (uv - 0.5) * vec2(aspect, 1.0) / zoom;

  // z 轴持续推进：近层流动更快、远层更慢，形成明显的纵深穿插感
  float z = t * 0.22;
  float zNear = z * 1.30;
  float zFar = z * 0.62 + 4.0;

  // 两级 3D 域扭曲，形成分形流体
  vec2 w1 = vec2(
    fbm(vec3(p * 1.55 + vec2(0.0, 1.3), zNear)),
    fbm(vec3(p * 1.55 + vec2(5.2, 2.8), zFar))
  ) - 0.42;
  float f1 = fbm(vec3(p * 1.30 + w1 * 2.4, zNear + 6.0));
  float f2 = fbm(vec3(p * 2.15 - w1 * 1.9, zFar + 9.0));

  float field = f1 * 0.68 + f2 * 0.32;
  float energy = smoothstep(0.22, 0.74, field);
  float ridges = pow(clamp(1.0 - abs(f2 * 2.0 - 1.0), 0.0, 1.0), 3.0);

  // 色相与能量解耦：蓝、绿、黄、红四色在画面各处都均匀出现
  float hue = w1.x * 2.0 + w1.y * 1.5 + field * 0.35 + p.x * 0.20 - p.y * 0.15;
  vec3 colA = acid(hue);
  vec3 colB = acid(hue + 0.24 + 0.08 * sin(t * 0.17));
  vec3 col = mix(colA, colB, ridges * 0.8);
  // 灰化：降低酸性颜色的饱和度，更克制耐看
  float luma = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(luma), col, 0.58);

  vec2 vc = (uv - 0.5) * vec2(aspect, 1.0);
  float vig = smoothstep(1.25, 0.15, length(vc));

  vec3 finalColor;
  if (uLight > 0.5) {
    // 浅色：粉彩流体，保持背景明亮
    vec3 paper = vec3(0.945, 0.955, 0.985);
    finalColor = mix(paper, col, 0.12 + 0.22 * energy + 0.10 * ridges);
    finalColor = mix(finalColor, vec3(1.0), 0.10 * (1.0 - vig));
  } else {
    // 深色：暗底上低饱和、偏灰的酸性流体
    vec3 base = vec3(0.018, 0.019, 0.030);
    vec3 ink = base + col * (0.05 + 0.30 * energy) * (0.80 + 0.20 * breathe);
    ink += col * ridges * (0.07 + 0.09 * energy);
    ink *= 0.28 + 0.72 * vig;
    finalColor = ink;
  }

  outColor = vec4(finalColor, 1.0);
}
`;

/**
 * RGB 酸性 3D 分形流体背景：缓慢流动、带呼吸缩放与 z 轴纵深推进；
 * 以低分辨率渲染再由 CSS 平滑放大，保证与字符层、晶体同时保持流畅。
 */
export function AcidFluid({ light = false, className = "" }: AcidFluidProps) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      // 静态降级：保留一张柔和的静态渐变底
      canvas.style.background = light
        ? "radial-gradient(80% 80% at 70% 30%, #e9ecff, #f5f7ff 60%, #eef1fa)"
        : "radial-gradient(80% 80% at 70% 30%, #1b1b4a, #0a0b18 62%, #07080f)";
      return;
    }

    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "default" });
    if (!gl) return;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const fs = compile(gl.FRAGMENT_SHADER, FRAG);
    const prog = gl.createProgram()!;
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.bindAttribLocation(prog, 0, "aPos");
    gl.linkProgram(prog);
    gl.useProgram(prog);

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const uRes = gl.getUniformLocation(prog, "uRes");
    const uTime = gl.getUniformLocation(prog, "uTime");
    const uLight = gl.getUniformLocation(prog, "uLight");
    gl.uniform1f(uLight, light ? 1 : 0);

    let W = 1;
    let H = 1;
    // 流体较柔和，低分辨率（约 0.6 倍 CSS 像素）渲染后由 CSS 平滑放大即可
    const resize = () => {
      W = Math.max(1, canvas.clientWidth);
      H = Math.max(1, canvas.clientHeight);
      const scale = 0.6;
      canvas.width = Math.max(1, Math.round(W * scale));
      canvas.height = Math.max(1, Math.round(H * scale));
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.uniform2f(uRes, canvas.width, canvas.height);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    let dead = false;
    let raf = 0;
    const start = performance.now();
    const frame = (now: number) => {
      if (dead) return;
      gl.useProgram(prog);
      gl.uniform1f(uTime, ((now - start) / 1000) * (light ? 0.85 : 1));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
    };
  }, [light]);

  return <canvas ref={ref} aria-hidden="true" className={`xa-fluid ${className}`} />;
}

export default AcidFluid;
