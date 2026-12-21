import { useEffect, useRef } from "react";
import { cn } from "../../utils/cn";

export interface FluidLogo {
  /** Logo 图片地址（import 的 PNG 资源） */
  src: string;
  /** 展示边长（CSS px） */
  size: number;
}

export interface FluidWordmarkProps {
  /** 展示文本（用于布局测量、无障碍读取与字形纹理绘制） */
  text: string;
  className?: string;
  /** 可选品牌图标：放在文字左侧，与文字共用同一物理场 / RGB 分离 / 推挤流动 */
  logo?: FluidLogo;
}

/**
 * 品牌字标：原生文字（可选 logo） + WebGL2 字形纹理叠加。
 *
 * <p>鼠标经过某个字符或 logo 附近时，仅该局部出现「分形扭曲 + RGB 分离 + 柔和模糊」；
 * 指针滑动时由点阵弹簧物理（参考 wavy-lines：推力沿鼠标运动方向、弹簧回位、摩擦阻尼）
 * 真实推挤字形与 logo，产生带惯性回弹的流动感。WebGL2 不可用或 prefers-reduced-motion 时保持原生内容。
 *
 * @author xiaolin
 */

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

uniform sampler2D uTex;
uniform sampler2D uLogoTex;
uniform sampler2D uField;
uniform vec2 uCss;
uniform vec2 uMouse;
uniform float uRadius;
uniform float uStrength;
uniform float uBlur;
uniform float uSplit;
uniform float uDistort;
uniform float uPushMax;
uniform float uTime;
uniform float uHasLogo;
uniform vec3 uColor;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

/* 分形布朗运动：四层噪声叠加，形成自然卷曲的扭曲流场 */
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.5;
  for (int i = 0; i < 4; i++) {
    v += a * noise(p);
    p = p * 2.03 + vec2(17.1, 9.2);
    a *= 0.5;
  }
  return v / 0.9375;
}

/* 画布坐标系（CSS px，顶左原点）取样字形覆盖率；画布四周留有安全边距供字形被推挤 */
float cover(vec2 px) {
  vec2 uv = px / uCss;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return 0.0;
  return texture(uTex, vec2(uv.x, 1.0 - uv.y)).a;
}

/* Logo 颜色：纹理上传时已预乘 alpha，rgb 即预乘颜色，a 为不透明度 */
vec4 logoAt(vec2 px) {
  if (uHasLogo < 0.5) return vec4(0.0);
  vec2 uv = px / uCss;
  if (uv.x < 0.0 || uv.y < 0.0 || uv.x > 1.0 || uv.y > 1.0) return vec4(0.0);
  return texture(uLogoTex, vec2(uv.x, 1.0 - uv.y));
}

void main() {
  vec2 p = vec2(vUv.x * uCss.x, (1.0 - vUv.y) * uCss.y);

  /* 物理位移场：由 CPU 点阵弹簧模拟逐帧回传（±uPushMax 归一编码） */
  vec2 phys = (texture(uField, clamp(p / uCss, 0.0, 1.0)).rg * 2.0 - 1.0) * uPushMax;
  /* 位移场强度按最大幅值的一半归一：中等推挤也能带出明显色散与模糊 */
  float rawPush = length(phys) / max(uPushMax * 0.5, 1e-3);
  float push = smoothstep(0.04, 0.9, rawPush);

  /* 悬停局部作用域：只影响指针附近的字符 / logo，边缘平滑衰减 */
  float d = distance(p, uMouse);
  float m = 1.0 - smoothstep(uRadius * 0.22, uRadius, d);
  m = smoothstep(0.0, 1.0, m) * uStrength;

  if (m < 0.002 && push < 0.002) {
    float a = cover(p);
    vec4 lg = logoAt(p);
    vec3 rgb = uColor * a + lg.rgb;
    float alpha = a + lg.a * (1.0 - a);
    outColor = vec4(min(rgb, vec3(alpha)), alpha);
    return;
  }

  /* 活动强度：悬停 + 物理推移共同驱动模糊 / 色散 / 分形扰动 */
  float act = clamp(m * 0.82 + push * 1.0, 0.0, 1.0);
  float t = uTime;

  /* 克制的分形扰动，随时间缓慢演化，被推挤处更明显 */
  vec2 np = p * 0.052;
  float n1 = fbm(np + vec2(t * 0.42, -t * 0.32));
  float n2 = fbm(np * 1.07 + vec2(4.7 - t * 0.36, 1.3 + t * 0.27));
  /* 物理位移取反采样：点阵被推向鼠标运动方向时，画面中的字形 / logo 同步向该方向流动 */
  vec2 disp = -phys + (vec2(n1, n2) - 0.5) * 2.0 * (uDistort * (0.35 * m + 0.65 * push + 0.2 * act));
  vec2 fine = vec2(
    noise(p * 0.17 + vec2(t * 0.72, 2.0)),
    noise(p * 0.17 + vec2(7.0, -t * 0.64))
  ) - 0.5;
  disp += fine * (uDistort * 0.4 * act);

  /* 柔和的圆盘高斯模糊与 RGB 分离，均按局部活动强度缩放 */
  float blur = uBlur * act;
  float splitAmt = uSplit * clamp(0.55 * m + 0.95 * push, 0.0, 1.0);
  vec2 split = vec2(splitAmt, splitAmt * 0.3);

  vec3 acc = vec3(0.0);
  vec3 accLogo = vec3(0.0);
  vec3 accLogoA = vec3(0.0);
  float wsum = 0.0;
  const int TAPS = 28;
  for (int i = 0; i < TAPS; i++) {
    float fi = float(i);
    float ang = fi * 2.39996323 + 0.7;
    float rr = sqrt((fi + 0.5) / float(TAPS));
    vec2 off = vec2(cos(ang), sin(ang)) * (rr * blur * 2.5);
    float w = 1.0 - 0.5 * rr * rr;
    vec2 base = p + disp + off;
    acc.r += cover(base + split) * w;
    acc.g += cover(base) * w;
    acc.b += cover(base - split) * w;
    if (uHasLogo > 0.5) {
      vec4 lR = logoAt(base + split);
      vec4 lG = logoAt(base);
      vec4 lB = logoAt(base - split);
      accLogo.r += lR.r * w;
      accLogo.g += lG.g * w;
      accLogo.b += lB.b * w;
      accLogoA.r += lR.a * w;
      accLogoA.g += lG.a * w;
      accLogoA.b += lB.a * w;
    }
    wsum += w;
  }
  float invW = 1.0 / max(wsum, 1e-4);
  acc *= invW;
  accLogo *= invW;
  accLogoA *= invW;

  float alphaText = max(acc.r, max(acc.g, acc.b));
  float lum = dot(uColor, vec3(0.2126, 0.7152, 0.0722));
  vec3 rgbText;
  if (lum < 0.45) {
    /* 浅底深字：各通道错位后在白底上等价于「缺失通道的补色」（青 / 红 / 黄等）色散边 */
    float spread = alphaText - min(acc.r, min(acc.g, acc.b));
    vec3 fringe = 1.0 - acc;
    vec3 tint = mix(uColor, fringe, smoothstep(0.015, 0.32, spread));
    rgbText = tint * alphaText;
  } else {
    rgbText = acc * uColor;
  }

  float alphaLogo = max(accLogoA.r, max(accLogoA.g, accLogoA.b));
  vec3 rgb = rgbText + accLogo;
  float alpha = alphaText + alphaLogo * (1.0 - alphaText);
  rgb = min(rgb, vec3(alpha));
  outColor = vec4(rgb, alpha);
}
`;

const MAX_DPR = 2;

function parseColor(value: string): [number, number, number] {
  const rgb = value.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
  if (rgb) return [Number(rgb[1]) / 255, Number(rgb[2]) / 255, Number(rgb[3]) / 255];
  const srgb = value.match(/color\(srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i);
  if (srgb) return [Number(srgb[1]), Number(srgb[2]), Number(srgb[3])];
  return [0.96, 0.96, 0.97];
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function FluidWordmark({ text, className, logo }: FluidWordmarkProps) {
  const hostRef = useRef<HTMLSpanElement>(null);
  const sourceRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const logoImgRef = useRef<HTMLImageElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const host = hostRef.current;
    const source = sourceRef.current;
    const textEl = textRef.current;
    const logoImg = logoImgRef.current;
    const canvas = canvasRef.current;
    if (!host || !source || !textEl || !canvas) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });
    if (!gl) return;

    const vs = compile(gl, gl.VERTEX_SHADER, VERT);
    const fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    if (!vs || !fs) return;
    const program = gl.createProgram();
    if (!program) return;
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.bindAttribLocation(program, 0, "aPos");
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return;
    }

    const uniform = (name: string) => gl.getUniformLocation(program, name);
    const u = {
      tex: uniform("uTex"),
      logoTex: uniform("uLogoTex"),
      field: uniform("uField"),
      css: uniform("uCss"),
      mouse: uniform("uMouse"),
      radius: uniform("uRadius"),
      strength: uniform("uStrength"),
      blur: uniform("uBlur"),
      split: uniform("uSplit"),
      distort: uniform("uDistort"),
      pushMax: uniform("uPushMax"),
      time: uniform("uTime"),
      hasLogo: uniform("uHasLogo"),
      color: uniform("uColor"),
    };

    const vao = gl.createVertexArray();
    const buf = gl.createBuffer();
    if (!vao || !buf) return;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    const logoTexture = gl.createTexture();
    const fieldTex = gl.createTexture();
    if (!texture || !logoTexture || !fieldTex) return;
    for (const tex of [texture, logoTexture, fieldTex]) {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    }

    gl.useProgram(program);
    gl.uniform1i(u.tex, 0);
    gl.uniform1i(u.field, 1);
    gl.uniform1i(u.logoTex, 2);
    gl.uniform1f(u.hasLogo, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    let disposed = false;
    let raf = 0;
    let running = false;
    let lastNow = 0;
    let time = 0;
    let strength = 0;
    let inside = false;
    let logoReady = false;

    const mouse = { x: 0, y: 0, sx: 0, sy: 0, lx: 0, ly: 0, vs: 0, a: 0, set: false };

    const metrics = {
      radius: 28,
      blur: 1.5,
      split: 3.5,
      distort: 3,
      pushMax: 12,
      pushRadius: 44,
      pad: 20,
      cssW: 1,
      cssH: 1,
      color: [0.96, 0.96, 0.97] as [number, number, number],
    };

    /* ---------- 物理点阵：每个点独立位移 / 速度（canvas CSS px，左上原点） ---------- */
    let cols = 0;
    let rows = 0;
    let fieldData = new Uint8Array(0);
    let restX = new Float32Array(0);
    let restY = new Float32Array(0);
    let ox = new Float32Array(0);
    let oy = new Float32Array(0);
    let vx = new Float32Array(0);
    let vy = new Float32Array(0);
    let fieldDirty = false;
    let canvasCssW = 1;
    let canvasCssH = 1;

    const uploadField = () => {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fieldTex);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, fieldData);
      fieldDirty = true;
    };

    const clearField = () => {
      if (!fieldDirty) return;
      for (let i = 0; i < cols * rows; i++) {
        const o = i * 4;
        fieldData[o] = 128;
        fieldData[o + 1] = 128;
        fieldData[o + 2] = 255;
        fieldData[o + 3] = 255;
      }
      uploadField();
      fieldDirty = false;
    };

    const draw = () => {
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(program);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fieldTex);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, logoTexture);
      /* uCss 使用 CSS 逻辑尺寸（canvas.width 含 DPR） */
      gl.uniform2f(u.css, canvasCssW, canvasCssH);
      gl.uniform2f(u.mouse, mouse.sx, mouse.sy);
      gl.uniform1f(u.radius, metrics.radius);
      gl.uniform1f(u.strength, strength);
      gl.uniform1f(u.blur, metrics.blur);
      gl.uniform1f(u.split, metrics.split);
      gl.uniform1f(u.distort, metrics.distort);
      gl.uniform1f(u.pushMax, metrics.pushMax);
      gl.uniform1f(u.time, time);
      gl.uniform1f(u.hasLogo, logoReady && logo ? 1 : 0);
      gl.uniform3f(u.color, metrics.color[0], metrics.color[1], metrics.color[2]);
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    const rebuild = () => {
      if (disposed) return;
      const rect = source.getBoundingClientRect();
      const cssW = Math.max(1, rect.width);
      const cssH = Math.max(1, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
      const style = getComputedStyle(textEl);
      const fontSize = parseFloat(style.fontSize) || 24;

      /* 画布在内容四周留出安全边距：字形 / logo 被物理推挤、扭曲或模糊时不会被裁切 */
      const pad = Math.ceil(fontSize * 0.66);
      metrics.pad = pad;
      metrics.radius = fontSize * 0.9;
      metrics.blur = fontSize * 0.05;
      metrics.split = fontSize * 0.105;
      metrics.distort = fontSize * 0.08;
      metrics.pushMax = fontSize * 0.3;
      metrics.pushRadius = fontSize * 1.15;
      metrics.cssW = cssW;
      metrics.cssH = cssH;
      metrics.color = parseColor(getComputedStyle(textEl).color);

      canvasCssW = cssW + pad * 2;
      canvasCssH = cssH + pad * 2;
      canvas.style.left = `${-pad}px`;
      canvas.style.top = `${-pad}px`;
      canvas.style.width = `${canvasCssW}px`;
      canvas.style.height = `${canvasCssH}px`;
      const bw = Math.max(1, Math.round(canvasCssW * dpr));
      const bh = Math.max(1, Math.round(canvasCssH * dpr));
      canvas.width = bw;
      canvas.height = bh;

      /* 文字覆盖率纹理：白字透明底，按文本元素自身位置与字号计算基线 */
      const raster = document.createElement("canvas");
      raster.width = bw;
      raster.height = bh;
      const ctx = raster.getContext("2d");
      if (ctx) {
        ctx.scale(dpr, dpr);
        ctx.clearRect(0, 0, canvasCssW, canvasCssH);
        ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
        const spaced = ctx as CanvasRenderingContext2D & { letterSpacing?: string };
        if ("letterSpacing" in ctx) {
          spaced.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
        }
        const measured = ctx.measureText(text);
        const ascent = measured.fontBoundingBoxAscent ?? fontSize * 0.8;
        const descent = measured.fontBoundingBoxDescent ?? fontSize * 0.2;
        const textRect = textEl.getBoundingClientRect();
        const textLeft = textRect.left - rect.left + pad;
        const textTop = textRect.top - rect.top + pad;
        const baseline = textTop + (textRect.height - (ascent + descent)) / 2 + ascent;
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "left";
        ctx.textBaseline = "alphabetic";
        ctx.fillText(text, textLeft, baseline);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, raster);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);

      /* Logo 颜色纹理：保留原色，上传时预乘 alpha；与文字处于同一画布 / 物理场 */
      const logoRaster = document.createElement("canvas");
      logoRaster.width = bw;
      logoRaster.height = bh;
      const lctx = logoRaster.getContext("2d");
      if (lctx) {
        lctx.scale(dpr, dpr);
        lctx.clearRect(0, 0, canvasCssW, canvasCssH);
        if (logo && logoReady && logoImg && logoImg.complete && logoImg.naturalWidth > 0) {
          const logoRect = logoImg.getBoundingClientRect();
          lctx.imageSmoothingEnabled = true;
          lctx.imageSmoothingQuality = "high";
          lctx.drawImage(logoImg, logoRect.left - rect.left + pad, logoRect.top - rect.top + pad, logoRect.width, logoRect.height);
        }
      }
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, logoTexture);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, logoRaster);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

      /* 重建物理点阵与位移场纹理（网格间距约 0.085em） */
      const cell = Math.max(3, fontSize * 0.085);
      cols = Math.max(2, Math.ceil(canvasCssW / cell) + 1);
      rows = Math.max(2, Math.ceil(canvasCssH / cell) + 1);
      const count = cols * rows;
      restX = new Float32Array(count);
      restY = new Float32Array(count);
      ox = new Float32Array(count);
      oy = new Float32Array(count);
      vx = new Float32Array(count);
      vy = new Float32Array(count);
      const stepX = canvasCssW / (cols - 1);
      const stepY = canvasCssH / (rows - 1);
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const idx = j * cols + i;
          restX[idx] = i * stepX;
          restY[idx] = j * stepY;
        }
      }
      fieldData = new Uint8Array(count * 4);
      for (let i = 0; i < count; i++) {
        fieldData[i * 4] = 128;
        fieldData[i * 4 + 1] = 128;
        fieldData[i * 4 + 2] = 255;
        fieldData[i * 4 + 3] = 255;
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, fieldTex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, cols, rows, 0, gl.RGBA, gl.UNSIGNED_BYTE, fieldData);
      fieldDirty = false;
      mouse.set = false;

      draw();
    };

    const frame = (now: number) => {
      if (disposed) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;
      const f = Math.min(2.2, dt * 60);

      /* ---------- 全局悬停淡入淡出 ---------- */
      const target = inside ? 1 : 0;
      /* 离开命中区后缓慢淡出：配合物理回弹，避免色散 / 模糊瞬间复位 */
      const rate = target > strength ? 11 : 3.5;
      strength += (target - strength) * (1 - Math.exp(-dt * rate));
      if (Math.abs(target - strength) < 0.001) strength = target;

      /* ---------- 指针模型：平滑位置 / 逐帧速度 / 移动方向（同 wavy-lines 参考） ---------- */
      if (mouse.set) {
        const ease = 1 - Math.exp(-dt * 6.5);
        mouse.sx += (mouse.x - mouse.sx) * ease;
        mouse.sy += (mouse.y - mouse.sy) * ease;

        let dx = mouse.x - mouse.lx;
        let dy = mouse.y - mouse.ly;
        let moved = Math.hypot(dx, dy);
        const jumpLimit = Math.max(240, 13000 * dt);
        if (moved > jumpLimit) {
          /* 仅真正的跨屏瞬移才重置（阈值远高于正常快速滑动）：避免快速上下滑动被误判复位 */
          dx = 0;
          dy = 0;
          moved = 0;
          mouse.sx = mouse.x;
          mouse.sy = mouse.y;
          mouse.lx = mouse.x;
          mouse.ly = mouse.y;
          mouse.vs *= 0.3;
        } else {
          if (moved > 0.01) mouse.a = Math.atan2(dy, dx);
          const vsTarget = Math.min(60, moved / Math.max(f, 0.25));
          mouse.vs += (vsTarget - mouse.vs) * (1 - Math.exp(-dt * 9));
          if (mouse.vs < 0.02) mouse.vs = 0;
          mouse.lx = mouse.x;
          mouse.ly = mouse.y;
        }
      }

      /* ---------- 点阵弹簧物理：沿鼠标运动方向推力 + 弹簧回位 + 摩擦阻尼 ---------- */
      let physBusy = false;
      const count = restX.length;
      if (count > 0) {
        const speed = mouse.set ? mouse.vs : 0;
        const ca = Math.cos(mouse.a);
        const sa = Math.sin(mouse.a);
        const pull = speed > 0.05 ? Math.max(metrics.pushRadius, speed * 1.2) : 0;
        const pull2 = pull * pull;
        const pushAmp = speed * 0.014 * f;
        const damp = Math.pow(0.925, f);
        const spring = 0.005 * f;
        const integrate = 2 * f;
        let energy = 0;

        for (let i = 0; i < count; i++) {
          let nvx = vx[i];
          let nvy = vy[i];
          if (pull > 0) {
            const ddx = restX[i] - mouse.sx;
            const ddy = restY[i] - mouse.sy;
            const d2 = ddx * ddx + ddy * ddy;
            if (d2 < pull2) {
              const fall = 1 - Math.sqrt(d2) / pull;
              const force = fall * pushAmp;
              nvx += ca * force;
              nvy += sa * force;
            }
          }
          const dxo = ox[i];
          const dyo = oy[i];
          nvx = (nvx - dxo * spring) * damp;
          nvy = (nvy - dyo * spring) * damp;
          let nx = dxo + nvx * integrate;
          let ny = dyo + nvy * integrate;
          const lim = metrics.pushMax;
          if (nx > lim) nx = lim;
          else if (nx < -lim) nx = -lim;
          if (ny > lim) ny = lim;
          else if (ny < -lim) ny = -lim;
          vx[i] = nvx;
          vy[i] = nvy;
          ox[i] = nx;
          oy[i] = ny;
          const e = Math.abs(nx) + Math.abs(ny) + (Math.abs(nvx) + Math.abs(nvy)) * 2;
          if (e > energy) energy = e;
        }

        if (energy > 0.03) {
          physBusy = true;
          const inv = 0.5 / metrics.pushMax;
          for (let i = 0; i < count; i++) {
            const o = i * 4;
            let rx = ox[i] * inv + 0.5;
            let ry = oy[i] * inv + 0.5;
            if (rx < 0) rx = 0;
            else if (rx > 1) rx = 1;
            if (ry < 0) ry = 0;
            else if (ry > 1) ry = 1;
            fieldData[o] = (rx * 255) | 0;
            fieldData[o + 1] = (ry * 255) | 0;
          }
          uploadField();
        } else if (fieldDirty) {
          ox.fill(0);
          oy.fill(0);
          vx.fill(0);
          vy.fill(0);
          clearField();
        }
      }

      if (inside || strength > 0.001 || physBusy) time += dt;
      draw();

      if (inside || strength > 0.001 || physBusy) {
        raf = requestAnimationFrame(frame);
      } else {
        running = false;
      }
    };

    const wake = () => {
      if (running || disposed) return;
      running = true;
      lastNow = performance.now();
      raf = requestAnimationFrame(frame);
    };

    const onMove = (e: PointerEvent) => {
      const rect = source.getBoundingClientRect();
      const padHit = metrics.radius * 1.06;
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const hit = x >= -padHit && y >= -padHit && x <= rect.width + padHit && y <= rect.height + padHit;
      inside = hit;
      /* 鼠标坐标转到画布坐标系（含安全边距偏移） */
      const cx = x + metrics.pad;
      const cy = y + metrics.pad;
      if (!mouse.set) {
        mouse.sx = cx;
        mouse.sy = cy;
        mouse.lx = cx;
        mouse.ly = cy;
        mouse.set = true;
      }
      mouse.x = cx;
      mouse.y = cy;
      if (hit) wake();
    };
    const onLeave = () => {
      inside = false;
      if (running) wake();
    };
    const onDocLeave = (e: Event) => {
      /* 仅指针真正离开窗口（relatedTarget 为空）才淡出，避免在元素间移动误触发 */
      if (!(e as PointerEvent).relatedTarget) onLeave();
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("blur", onLeave);
    document.addEventListener("pointerleave", onDocLeave);

    const observer = new ResizeObserver(() => {
      if (disposed) return;
      rebuild();
    });
    observer.observe(source);

    const themeObserver = new MutationObserver(() => {
      if (disposed) return;
      metrics.color = parseColor(getComputedStyle(textEl).color);
      if (!running) draw();
    });
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });

    const onLogoLoad = () => {
      if (disposed) return;
      logoReady = true;
      rebuild();
    };
    if (logo && logoImg) {
      if (logoImg.complete && logoImg.naturalWidth > 0) logoReady = true;
      else logoImg.addEventListener("load", onLogoLoad);
    }

    rebuild();
    host.dataset.fluid = "on";
    document.fonts?.ready
      .then(() => {
        if (!disposed) rebuild();
      })
      .catch(() => {});

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      observer.disconnect();
      themeObserver.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("blur", onLeave);
      document.removeEventListener("pointerleave", onDocLeave);
      logoImg?.removeEventListener("load", onLogoLoad);
      delete host.dataset.fluid;
      gl.deleteTexture(texture);
      gl.deleteTexture(logoTexture);
      gl.deleteTexture(fieldTex);
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      gl.deleteProgram(program);
    };
  /* 依赖原始值而非 logo 对象：父组件任何重渲染（输入框 / 选项聚焦、键入等）都不能重建 WebGL 与物理态 */
  }, [text, logo?.src, logo?.size]);

  return (
    <span ref={hostRef} className={cn("xa-fluidword", logo && "xa-fluidword--logo", className)}>
      <span ref={sourceRef} className="xa-fluidword__source">
        {logo && (
          <img
            ref={logoImgRef}
            className="xa-fluidword__logo"
            src={logo.src}
            alt=""
            width={logo.size}
            height={logo.size}
            draggable={false}
          />
        )}
        <span ref={textRef} className="xa-fluidword__text">
          {text}
        </span>
      </span>
      <canvas ref={canvasRef} className="xa-fluidword__canvas" aria-hidden="true" />
    </span>
  );
}
