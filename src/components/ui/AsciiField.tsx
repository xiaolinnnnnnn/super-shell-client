import { useEffect, useRef } from "react";

export type AsciiFieldProps = {
  /** 字符颜色，由淡到浓：三段色值沿强度渐变混合 */
  colors?: [string, string, string];
  /** 由淡到浓的字符序列，第一个字符视为空白 */
  characters?: string;
  /** 单个字符格的宽度（像素），高度为宽度的 1.6 倍 */
  cell?: number;
  /** 鼠标静止或无鼠标时，用不可见的漫游光标持续绘制 */
  wander?: boolean;
  /** 首次出现时从左向右扫过一遍字符 */
  sweep?: boolean;
  /** 绘制字符使用的字体 */
  font?: string;
  /** 需要暗化保护的元素选择器（文字区域），其等比矩形内字符明显变淡且边缘柔和过渡 */
  maskSelector?: string;
  className?: string;
};

const INTRO = 2.4;
const IDLE_AFTER = 1800;
/* 文字保护蒙版参数（CSS 像素） */
const MASK_MAX = 16;
const MASK_STRENGTH = 0.42;
const MASK_FEATHER = 22;
const MASK_RADIUS = 16;
const MASK_PAD_X = 26;
const MASK_PAD_Y = 16;

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const head = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
`;

/* 轨迹：Lusion ScreenPaint 的简化实现，1/4 分辨率的颜料纹理记录指针轨迹与速度，
   由模糊副本推动自身流动。 */
const COPY = `${head}
uniform sampler2D uTexture;
void main() { o = texture(uTexture, vUv); }`;

const BLUR = `${head}
uniform sampler2D uTexture;
uniform vec2 uDelta;
void main() {
  vec4 c = texture(uTexture, vUv) * 0.1633;
  vec2 d = uDelta;
  c += (texture(uTexture, vUv - d) + texture(uTexture, vUv + d)) * 0.1531; d += uDelta;
  c += (texture(uTexture, vUv - d) + texture(uTexture, vUv + d)) * 0.12245; d += uDelta;
  c += (texture(uTexture, vUv - d) + texture(uTexture, vUv + d)) * 0.0918; d += uDelta;
  c += (texture(uTexture, vUv - d) + texture(uTexture, vUv + d)) * 0.051;
  o = c;
}`;

const PAINT = `${head}
uniform sampler2D uLow, uPrev;
uniform vec2 uTexel;
uniform vec4 uFrom, uTo; // xy: 像素坐标，z: 半径，w: 权重
uniform float uPush;
uniform vec3 uFade; // 速度、权重 1、权重 2
uniform vec2 uVel;
vec2 segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
  return vec2(length(pa - ba * h), h);
}
void main() {
  vec2 s = segment(gl_FragCoord.xy, uFrom.xy, uTo.xy);
  vec2 rw = mix(uFrom.zw, uTo.zw, s.y);
  float d = (1.0 - smoothstep(-0.01, max(rw.x, 1e-4), s.x)) * step(1e-4, rw.x);
  vec2 push = (0.5 - texture(uLow, vUv).xy) * uPush;
  vec4 data = texture(uPrev, vUv + push * uTexel);
  data.xy -= 0.5;
  vec4 delta = (uFade.xxyz - 1.0) * data;
  delta += vec4(uVel * d, rw.yy * d);
  delta.zw = sign(delta.zw) * max(vec2(0.004), abs(delta.zw));
  data += delta;
  data.xy += 0.5;
  o = clamp(data, 0.0, 1.0);
}`;

/* 字符层：轨迹经过之处透出缓慢漂移的光，以字符形式呈现。 */
const FRAG = `#version 300 es
precision highp float;
uniform vec2 uRes;
uniform vec2 uCell;
uniform float uTime;
uniform sampler2D uPaint;
uniform sampler2D uLow;
uniform sampler2D uAtlas;
uniform float uCount;
uniform vec3 uC0;
uniform vec3 uC1;
uniform vec3 uC2;
uniform vec4 uMasks[16]; // 文字保护矩形：xy 左上角、zw 尺寸（画布设备像素）
uniform int uMaskCount;
uniform float uMaskFeather;
uniform float uMaskRadius;
uniform float uMaskStrength;
out vec4 outColor;

float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p *= 2.02; a *= 0.5; }
  return v;
}

/* 圆角矩形蒙版：dist < 0 在内部，边缘按 feather 高斯式平滑过渡 */
float roundedMask(vec2 p, vec4 r, float radius, float feather) {
  vec2 c = r.xy + r.zw * 0.5;
  vec2 halfSize = r.zw * 0.5;
  vec2 d = abs(p - c) - halfSize + radius;
  float dist = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - radius;
  return 1.0 - smoothstep(-feather, feather, dist);
}

void main() {
  // 网格从左上角开始，和文字排版一致
  vec2 fc = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 cell = floor(fc / uCell);
  vec2 local = fract(fc / uCell);
  vec2 centre = (cell + 0.5) * uCell / uRes;
  vec2 uv = vec2(centre.x, 1.0 - centre.y);

  // 轨迹浓度来自清晰的颜料纹理，流向来自模糊副本（柔和的光带）
  vec4 paint = texture(uPaint, uv);
  float weight = (paint.z + paint.w) * 0.5;
  float reveal = smoothstep(0.003, 0.05, weight);
  if (reveal < 0.02) discard;
  vec4 low = texture(uLow, uv);
  vec2 flow = (0.5 - low.xy) * 2.0 * (low.z + low.w) * 0.5;
  float age = clamp(low.z - low.w, 0.0, 1.0);

  vec2 q = (centre - flow * vec2(0.08, -0.08)) * vec2(uRes.x / uRes.y, 1.0) * 2.6;
  float light = fbm(q + vec2(uTime * 0.04, -uTime * 0.03) + age * 0.8 + fbm(q * 1.4 - uTime * 0.02));
  light = smoothstep(0.2, 0.85, light);

  float tick = floor(uTime * 1.5 + hash(cell) * 7.0);
  float jitter = hash(cell + tick * 17.31) - 0.5;
  float blank = step(hash(cell * 1.7 + tick * 3.13), 0.22);
  float level = clamp(light * 0.8 + reveal * 0.35 + jitter * 0.3, 0.0, 0.999);
  float glyph = texture(uAtlas, vec2((floor(level * uCount) + local.x) / uCount, local.y)).a;

  // 暗格用最淡的颜色，中等用中间色，最亮处用最浓的颜色
  vec3 ink = mix(uC0, uC1, smoothstep(0.2, 0.6, level));
  ink = mix(ink, uC2, smoothstep(0.65, 0.95, level));
  float a = glyph * (1.0 - blank) * reveal * (0.25 + 0.55 * light);

  // 文字区域保护：蒙版内保留约 58% 的字形亮度（仍有淡化保护、不回到 100%），
  // 并且只对蒙版内字符提高饱和度与鲜艳度，避免保护区内发灰、失去色彩
  float protect = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i < uMaskCount) {
      protect = max(protect, roundedMask(fc, uMasks[i], uMaskRadius, uMaskFeather));
    }
  }
  float lum = dot(ink, vec3(0.2126, 0.7152, 0.0722));
  vec3 vivid = clamp(mix(vec3(lum), ink, 1.4) * 1.08, 0.0, 1.0);
  ink = mix(ink, vivid, protect);
  a *= 1.0 - protect * uMaskStrength;
  outColor = vec4(ink * a, a);
}
`;

const hexToVec = (hex: string) => {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? [...h].map((c) => c + c).join("") : h, 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] as const;
};

/**
 * 字符流体背景：只在光标经过处显形，移动鼠标会拖出流动、渐隐的字符轨迹；
 * 当鼠标静止（或没有鼠标）时由不可见的漫游光标持续绘制，始终播放不停止。
 * 放在登录/注册页内容之下，监听整个窗口的指针事件，不遮挡内容交互。
 */
export function AsciiField({
  colors = ["#2942ff", "#8c5cff", "#dbd1ff"],
  characters = " .:-+x*#%@",
  cell = 10,
  wander = true,
  sweep = true,
  font = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  maskSelector,
  className = "",
}: AsciiFieldProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [c0, c1, c2] = colors;

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
    if (!gl || gl.isContextLost() || !gl.getExtension("EXT_color_buffer_float")) return;

    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const vs = compile(gl.VERTEX_SHADER, VERT);
    const shaders: WebGLShader[] = [vs];
    const program = (src: string) => {
      const fs = compile(gl.FRAGMENT_SHADER, src);
      shaders.push(fs);
      const prog = gl.createProgram()!;
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.bindAttribLocation(prog, 0, "aPos");
      gl.linkProgram(prog);
      const u: Record<string, WebGLUniformLocation | null> = {};
      const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
      for (let k = 0; k < n; k++) {
        const name = gl.getActiveUniform(prog, k)!.name;
        u[name] = gl.getUniformLocation(prog, name);
      }
      return { p: prog, u };
    };
    const P = { copy: program(COPY), blur: program(BLUR), paint: program(PAINT), text: program(FRAG) };

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(P.text.p);
    gl.uniform1f(P.text.u.uCount, characters.length);
    gl.uniform3f(P.text.u.uC0, ...hexToVec(c0));
    gl.uniform3f(P.text.u.uC1, ...hexToVec(c1));
    gl.uniform3f(P.text.u.uC2, ...hexToVec(c2));
    gl.uniform1f(P.text.u.uMaskStrength, MASK_STRENGTH);
    gl.uniform1i(P.text.u.uMaskCount, 0);
    const maskLoc = gl.getUniformLocation(P.text.p, "uMasks[0]") ?? gl.getUniformLocation(P.text.p, "uMasks");

    type Target = { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number };
    const made: Target[] = [];
    // 颜料目标初始静止：速度 0.5，无权重
    const target = (w: number, h: number): Target => {
      const tex = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      const fbo = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0.5, 0.5, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const t = { tex, fbo, w, h };
      made.push(t);
      return t;
    };
    const freeTargets = () => {
      made.forEach((t) => {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fbo);
      });
      made.length = 0;
    };
    const draw = (dest: Target | null) => {
      if (dest) {
        gl.viewport(0, 0, dest.w, dest.h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, dest.fbo);
      } else {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const bind = (unit: number, tex: WebGLTexture) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      return unit;
    };

    const atlas = gl.createTexture()!;
    let W = 1;
    let H = 1;
    let curr: Target | null = null;
    let prevT: Target | null = null;
    let low: Target | null = null;
    let lowTmp: Target | null = null;
    let DPR = 1;

    const resize = () => {
      W = Math.max(1, canvas.clientWidth);
      H = Math.max(1, canvas.clientHeight);
      DPR = Math.min(window.devicePixelRatio || 1, 1.5);
      const dpr = DPR;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      gl.useProgram(P.text.p);
      gl.uniform2f(P.text.u.uRes, canvas.width, canvas.height);
      gl.uniform2f(P.text.u.uCell, cell * dpr, cell * 1.6 * dpr);
      gl.uniform1f(P.text.u.uMaskFeather, MASK_FEATHER * dpr);
      gl.uniform1f(P.text.u.uMaskRadius, MASK_RADIUS * dpr);
      // 字符图集：白字透明底，每个格一个字符，颜色由着色器决定
      const cw = Math.round(cell * dpr * 2);
      const ch = Math.round(cell * 1.6 * dpr * 2);
      const strip = document.createElement("canvas");
      strip.width = cw * characters.length;
      strip.height = ch;
      const sctx = strip.getContext("2d")!;
      sctx.fillStyle = "#fff";
      sctx.font = `500 ${ch * 0.62}px ${font}`;
      sctx.textAlign = "center";
      sctx.textBaseline = "middle";
      [...characters].forEach((c, k) => sctx.fillText(c, k * cw + cw / 2, ch / 2));
      gl.bindTexture(gl.TEXTURE_2D, atlas);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, strip);
      // 颜料目标取 1/4 尺寸，模糊副本取 1/8 尺寸
      freeTargets();
      curr = target(Math.max(16, Math.round(W / 4)), Math.max(16, Math.round(H / 4)));
      prevT = target(curr.w, curr.h);
      low = target(Math.max(8, Math.round(W / 8)), Math.max(8, Math.round(H / 8)));
      lowTmp = target(low.w, low.h);
      vel[0] = vel[1] = 0;
      lifted = true;
    };

    // 画笔（以 canvas 左上角为原点的 CSS 像素）：真实指针、开场扫过或漫游光标
    const brush = { x: 0, y: 0, px: 0, py: 0 };
    const from = [0, 0, 0, 0];
    const to = [0, 0, 0, 0];
    const vel = [0, 0];
    let lifted = true;
    let idle = 0;
    let source = "";

    const step = (dt: number, down: boolean, least: number, linger: number) => {
      if (!curr || !prevT || !low || !lowTmp) return;
      const f = dt * 60;
      const moved = Math.hypot(brush.x - brush.px, brush.y - brush.py);
      idle = moved > 0.5 ? 0 : idle + dt;
      let radius = down ? Math.max(70 * Math.min(moved / 90, 1), least) : 0;
      radius = (radius / H) * curr.h;
      const fade = Math.min(Math.max((idle - 0.25) * 2, 0), 1);
      const keep = 1 / linger;
      from[0] = to[0];
      from[1] = to[1];
      from[2] = to[2];
      from[3] = to[3];
      to[0] = (brush.x / W) * curr.w;
      to[1] = (1 - brush.y / H) * curr.h;
      to[2] = radius;
      to[3] = 1;
      if (lifted && down) {
        // 新的一笔从当前落点开始，不从上次位置拉线
        from[0] = to[0];
        from[1] = to[1];
        from[2] = to[2];
        from[3] = to[3];
        lifted = false;
      }
      if (!down) lifted = true;
      const damp = Math.pow(0.8, f);
      vel[0] = vel[0] * damp + (to[0] - from[0]) * dt * 0.8;
      vel[1] = vel[1] * damp + (to[1] - from[1]) * dt * 0.8;
      brush.px = brush.x;
      brush.py = brush.y;

      [curr, prevT] = [prevT, curr];
      gl.disable(gl.BLEND);
      gl.useProgram(P.paint.p);
      const u = P.paint.u;
      gl.uniform1i(u.uPrev, bind(0, prevT.tex));
      gl.uniform1i(u.uLow, bind(1, low.tex));
      gl.uniform2f(u.uTexel, 1 / curr.w, 1 / curr.h);
      gl.uniform4f(u.uFrom, from[0], from[1], from[2], from[3]);
      gl.uniform4f(u.uTo, to[0], to[1], to[2], to[3]);
      gl.uniform1f(u.uPush, 22);
      gl.uniform3f(u.uFade, Math.pow(0.96 - fade * 0.06, f), Math.pow(0.92 - fade * 0.1, f * keep), Math.pow(0.75 - fade * 0.1, f * keep));
      gl.uniform2f(u.uVel, vel[0], vel[1]);
      draw(curr);
      gl.useProgram(P.copy.p);
      gl.uniform1i(P.copy.u.uTexture, bind(0, curr.tex));
      draw(low);
      gl.useProgram(P.blur.p);
      for (let k = 0; k < 2; k++) {
        gl.uniform1i(P.blur.u.uTexture, bind(0, low.tex));
        gl.uniform2f(P.blur.u.uDelta, 1 / low.w, 0);
        draw(lowTmp);
        gl.uniform1i(P.blur.u.uTexture, bind(0, lowTmp.tex));
        gl.uniform2f(P.blur.u.uDelta, 0, 1 / low.h);
        draw(low);
      }
    };

    // 从页面文字区域同步蒙版矩形：每帧读取元素布局，跟随动画与界面切换
    const maskData = new Float32Array(MASK_MAX * 4);
    const updateMasks = () => {
      let count = 0;
      if (maskSelector) {
        const cr = canvas.getBoundingClientRect();
        const nodes = document.querySelectorAll<HTMLElement>(maskSelector);
        for (const el of nodes) {
          if (count >= MASK_MAX) break;
          const r = el.getBoundingClientRect();
          if (r.width <= 0 || r.height <= 0) continue;
          maskData[count * 4] = (r.left - cr.left - MASK_PAD_X) * DPR;
          maskData[count * 4 + 1] = (r.top - cr.top - MASK_PAD_Y) * DPR;
          maskData[count * 4 + 2] = (r.width + MASK_PAD_X * 2) * DPR;
          maskData[count * 4 + 3] = (r.height + MASK_PAD_Y * 2) * DPR;
          count += 1;
        }
      }
      gl.useProgram(P.text.p);
      gl.uniform1i(P.text.u.uMaskCount, count);
      if (count > 0 && maskLoc) gl.uniform4fv(maskLoc, maskData.subarray(0, count * 4));
    };

    const show = (t: number) => {
      if (!curr || !low) return;
      updateMasks();
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND);
      gl.useProgram(P.text.p);
      gl.uniform1f(P.text.u.uTime, t);
      gl.uniform1i(P.text.u.uPaint, bind(0, curr.tex));
      gl.uniform1i(P.text.u.uLow, bind(1, low.tex));
      gl.uniform1i(P.text.u.uAtlas, bind(2, atlas));
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };

    let dead = false;
    resize();
    document.fonts?.ready.then(() => !dead && resize());
    const ro = new ResizeObserver(() => {
      resize();
      wake();
    });
    ro.observe(canvas);

    const pointer = { x: 0, y: 0, on: false, movedAt: -Infinity };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const r = canvas.getBoundingClientRect();
      pointer.x = e.clientX - r.left;
      pointer.y = e.clientY - r.top;
      pointer.on = pointer.x >= 0 && pointer.y >= 0 && pointer.x <= r.width && pointer.y <= r.height;
      pointer.movedAt = performance.now();
      if (pointer.on) wake();
    };
    // 指针离开窗口/画布时立即抬笔并重置静止计时，重新进入不会跨屏拉出一条线
    const leave = () => {
      pointer.on = false;
      pointer.movedAt = -Infinity;
      lifted = true;
    };
    const out = (e: MouseEvent) => {
      if (!e.relatedTarget) leave();
    };
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("mouseout", out, { passive: true });
    window.addEventListener("blur", leave);
    document.addEventListener("pointerleave", leave);

    // 漫游光标初始即为满强度，开场扫过结束后无缝接上，画面不会停
    const auto = { level: 1 };
    let raf = 0;
    let running = false;
    let visible = false;
    let last = performance.now();
    let start = -1;
    const frame = (now: number) => {
      if (dead || !visible) {
        running = false;
        return;
      }
      const dt = Math.min(1 / 20, Math.max(1 / 240, (now - last) / 1000));
      last = now;
      if (start < 0) start = now;
      const t = (now - start) / 1000;

      // 本帧使用哪支画笔
      let down = false;
      let least = 0;
      let linger = 1;
      let next = "";
      let jumped = false;
      const active = pointer.on && now - pointer.movedAt < IDLE_AFTER;
      if (active) {
        // 指针一帧内位移过大（移出后从别处重新进入、光标瞬移）时断开旧笔迹，避免跨屏拉出长串
        const gap = Math.hypot(pointer.x - brush.x, pointer.y - brush.y);
        const jumpLimit = Math.max(120, Math.min(W, H) * 0.16);
        if (gap > jumpLimit) jumped = true;
        [brush.x, brush.y, down, next] = [pointer.x, pointer.y, true, "mouse"];
      } else if (sweep && t < INTRO) {
        // 入场：一次字符扫过，从左到右
        const k = t / INTRO;
        const e = 1 - (1 - k) ** 2;
        [brush.x, brush.y] = [W * (-0.1 + 1.2 * e), H * (0.42 + 0.1 * Math.sin(k * Math.PI * 2))];
        [down, least, linger, next] = [t > 0.05, 40, 3, "sweep"];
      } else if (wander) {
        // 真实指针静止后，不可见的漫游光标接替，柔和地淡入淡出
        auto.level += ((now - pointer.movedAt > IDLE_AFTER ? 1 : 0) - auto.level) * (1 - Math.exp(-dt * 0.8));
        const tw = t * 2.2;
        [brush.x, brush.y] = [W * (0.5 + 0.42 * Math.sin(tw * 0.21) * Math.cos(tw * 0.07)), H * (0.5 + 0.34 * Math.sin(tw * 0.29 + 1.3))];
        [down, least, linger, next] = [auto.level > 0.05, 34 * auto.level, 3, "wander"];
      }
      // 真实指针立即接管；静止一段时间后漫游再缓缓淡入
      if (active) auto.level = 0;
      if (next !== source) {
        // 切换来源时抬笔，并落在当前位置
        lifted = true;
        brush.px = brush.x;
        brush.py = brush.y;
        source = next;
      }
      if (jumped) {
        // 瞬移按新落笔处理：抬笔重置起笔点，只在新位置轻轻落一个柔和的墨点，不连接两端
        lifted = true;
        brush.px = brush.x;
        brush.py = brush.y;
        least = Math.max(least, 20);
      }

      step(dt, down, least, linger);
      show(t);
      // 只要在视口内就持续播放，不因轨迹淡出而停止
      raf = requestAnimationFrame(frame);
    };
    const wake = () => {
      if (running || !visible || dead) return;
      running = true;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    };
    // 离开视口时完全停止渲染，回到视口继续
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible) wake();
      else {
        cancelAnimationFrame(raf);
        running = false;
      }
    });
    io.observe(canvas);

    return () => {
      dead = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("mouseout", out);
      window.removeEventListener("blur", leave);
      document.removeEventListener("pointerleave", leave);
      // 只释放创建的资源，不丢失上下文：开发模式双挂载会复用同一个 canvas
      freeTargets();
      gl.deleteTexture(atlas);
      gl.deleteBuffer(buf);
      gl.deleteVertexArray(vao);
      Object.values(P).forEach((prog) => gl.deleteProgram(prog.p));
      shaders.forEach((sh) => gl.deleteShader(sh));
    };
  }, [c0, c1, c2, characters, cell, wander, sweep, font, maskSelector]);

  return <canvas ref={ref} aria-hidden="true" className={`xa-ascii ${className}`} />;
}

export default AsciiField;
