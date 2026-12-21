import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import * as THREE from "three";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { Environment, Lightformer, MeshTransmissionMaterial } from "@react-three/drei";

/* -------------------------------------------------------------------------- */
/*  自适应画质                                                                 */
/* -------------------------------------------------------------------------- */

type Quality = "low" | "medium" | "high";

interface QualitySpec {
  samples: number;
  resolution: number;
  motes: number;
  backside: boolean;
  maxDpr: number;
}

const QUALITY: Record<Quality, QualitySpec> = {
  low: { samples: 4, resolution: 192, motes: 22, backside: false, maxDpr: 1.2 },
  medium: { samples: 6, resolution: 256, motes: 36, backside: true, maxDpr: 1.4 },
  high: { samples: 8, resolution: 384, motes: 48, backside: true, maxDpr: 1.5 },
};

function detectQuality(): Quality {
  if (typeof window === "undefined") return "medium";
  const cores = navigator.hardwareConcurrency ?? 4;
  const w = window.innerWidth;
  if (w < 768 || cores <= 4) return "low";
  if (w < 1440 || cores <= 8) return "medium";
  return "high";
}

/* -------------------------------------------------------------------------- */
/*  景深后处理：前景清晰，随深度向背景渐进高斯模糊                              */
/* -------------------------------------------------------------------------- */

const DOF_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const DOF_FRAG = `
precision highp float;
uniform sampler2D tColor;
uniform sampler2D tDepth;
uniform vec2 uTexel;
uniform float uFocus;
uniform float uCurve;
uniform float uMaxBlur;
uniform float uNear;
uniform float uFar;
uniform float uExposure;
varying vec2 vUv;

// ACES Filmic 色调映射：渲染到 RenderTarget 时 three 不会做色调映射，
// 需要在这里补上，避免线性高光直接截断成死白
vec3 aces(vec3 x) {
  const float a = 2.51;
  const float b = 0.03;
  const float c = 2.43;
  const float d = 0.59;
  const float e = 0.14;
  return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
}

float linearDepth(float d) {
  float z = d * 2.0 - 1.0;
  return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
}

vec3 toSRGB(vec3 c) {
  c = max(c, vec3(0.0));
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
}

void main() {
  vec4 base = texture2D(tColor, vUv);
  float depth = linearDepth(texture2D(tDepth, vUv).x);
  // 焦平面之后的像素按指数曲线平滑加大模糊半径：范围更宽、过渡柔和、不硬截断
  float d = max(depth - uFocus, 0.0);
  float radius = uMaxBlur * (1.0 - exp(-d * uCurve));
  if (radius < 0.05) {
    if (base.a < 0.003) discard;
  } else if (base.a < 0.003) {
    // 透明背景仅在邻域有晶体/粒子时才向外扩散柔边，其余直接丢弃以节省采样
    vec2 o = radius * uTexel;
    vec2 dg = o * 0.7071;
    float probe = texture2D(tColor, vUv + vec2(o.x, 0.0)).a
      + texture2D(tColor, vUv - vec2(o.x, 0.0)).a
      + texture2D(tColor, vUv + vec2(0.0, o.y)).a
      + texture2D(tColor, vUv - vec2(0.0, o.y)).a
      + texture2D(tColor, vUv + dg).a
      + texture2D(tColor, vUv - dg).a
      + texture2D(tColor, vUv + vec2(dg.x, -dg.y)).a
      + texture2D(tColor, vUv + vec2(-dg.x, dg.y)).a;
    if (probe < 0.002) discard;
  }

  vec4 color = base;
  if (radius > 0.05) {
    // 圆盘高斯权重采样：越远离焦点，模糊半径越大
    vec4 sum = vec4(0.0);
    float total = 0.0;
    const int TAPS = 36;
    for (int i = 0; i < TAPS; i++) {
      float t = (float(i) + 0.5) / float(TAPS);
      float r = sqrt(t);
      float angle = float(i) * 2.39996323;
      vec2 offset = vec2(cos(angle), sin(angle)) * r * radius * uTexel;
      vec4 c = texture2D(tColor, vUv + offset);
      float w = exp(-r * r * 2.2);
      sum += c * w;
      total += w;
    }
    color = sum / total;
  }

  gl_FragColor = vec4(toSRGB(aces(color.rgb * uExposure)), color.a);
}
`;

/** 全局渲染通道：把场景渲染进带深度纹理的目标，再按深度做渐进取样的景深模糊 */
function DepthOfFieldPass({ focus, curve, maxBlur }: { focus: number; curve: number; maxBlur: number }) {
  const { size, viewport } = useThree();
  const width = Math.max(1, Math.floor(size.width * viewport.dpr));
  const height = Math.max(1, Math.floor(size.height * viewport.dpr));

  const target = useMemo(() => {
    const rt = new THREE.WebGLRenderTarget(width, height, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      type: THREE.HalfFloatType,
      depthBuffer: true,
    });
    rt.depthTexture = new THREE.DepthTexture(width, height);
    return rt;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    target.setSize(width, height);
  }, [target, width, height]);

  useEffect(
    () => () => {
      target.depthTexture?.dispose();
      target.dispose();
    },
    [target],
  );

  const pass = useMemo(() => {
    const geometry = new THREE.PlaneGeometry(2, 2);
    const material = new THREE.ShaderMaterial({
      vertexShader: DOF_VERT,
      fragmentShader: DOF_FRAG,
      uniforms: {
        tColor: { value: null },
        tDepth: { value: null },
        uTexel: { value: new THREE.Vector2(1, 1) },
        uFocus: { value: focus },
        uCurve: { value: curve },
        uMaxBlur: { value: maxBlur },
        uNear: { value: 0.1 },
        uFar: { value: 60 },
        uExposure: { value: 0.85 },
      },
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending,
    });
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { geometry, material, scene, camera };
  }, []);

  useEffect(
    () => () => {
      pass.geometry.dispose();
      pass.material.dispose();
    },
    [pass],
  );

  useFrame(({ gl, scene, camera }) => {
    const u = pass.material.uniforms;
    gl.setRenderTarget(target);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, true, true);
    gl.render(scene, camera);

    gl.setRenderTarget(null);
    gl.setClearColor(0x000000, 0);
    gl.clear(true, true, true);
    u.tColor.value = target.texture;
    u.tDepth.value = target.depthTexture;
    u.uTexel.value.set(1 / width, 1 / height);
    u.uFocus.value = focus;
    u.uCurve.value = curve;
    u.uMaxBlur.value = maxBlur * viewport.dpr;
    u.uNear.value = camera.near;
    u.uFar.value = camera.far;
    gl.render(pass.scene, pass.camera);
    gl.setRenderTarget(null);
  }, 1);

  return null;
}

/* -------------------------------------------------------------------------- */
/*  折射背景贴图：给透射材质提供蓝/绿/黄/红柔光背景，避免采样透明黑导致死黑阴影 */
/* -------------------------------------------------------------------------- */

function makeCrystalBackdrop(): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const size = 512;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const base = ctx.createLinearGradient(0, 0, size, size);
  base.addColorStop(0, "#14171e");
  base.addColorStop(0.5, "#0b0d12");
  base.addColorStop(1, "#15181f");
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, size, size);

  const blobs: Array<[number, number, number, string]> = [
    [0.18, 0.22, 0.55, "64, 104, 246"],
    [0.82, 0.26, 0.52, "56, 208, 134"],
    [0.72, 0.82, 0.52, "248, 214, 84"],
    [0.22, 0.80, 0.55, "244, 98, 88"],
    [0.52, 0.14, 0.34, "70, 198, 222"],
    [0.52, 0.90, 0.34, "250, 152, 76"],
  ];
  for (const [cx, cy, r, rgb] of blobs) {
    const g = ctx.createRadialGradient(cx * size, cy * size, 0, cx * size, cy * size, r * size);
    g.addColorStop(0, `rgba(${rgb}, 0.34)`);
    g.addColorStop(0.55, `rgba(${rgb}, 0.13)`);
    g.addColorStop(1, `rgba(${rgb}, 0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  // 斜向彩色光束：折射后会在晶体内部形成清晰的五颜六色色散条纹
  ctx.save();
  ctx.translate(size * 0.5, size * 0.5);
  ctx.rotate(-0.58);
  ctx.translate(-size * 0.5, -size * 0.5);
  ctx.globalCompositeOperation = "lighter";
  const beams: Array<[number, number, string]> = [
    [0.30, 0.065, "rgba(74, 142, 255, 0.07)"],
    [0.38, 0.05, "rgba(74, 226, 146, 0.06)"],
    [0.45, 0.055, "rgba(250, 224, 96, 0.07)"],
    [0.525, 0.06, "rgba(252, 108, 94, 0.07)"],
    [0.60, 0.045, "rgba(86, 202, 228, 0.06)"],
    [0.675, 0.05, "rgba(252, 158, 84, 0.05)"],
  ];
  for (const [x, w, color] of beams) {
    const g = ctx.createLinearGradient(x * size - w * size, 0, x * size + w * size, 0);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(0.5, color);
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = g;
    ctx.fillRect((x - w) * size, -size, w * 2 * size, size * 3);
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/* -------------------------------------------------------------------------- */
/*  棱镜晶体                                                                   */
/* -------------------------------------------------------------------------- */

function Crystal({
  pointer,
  reducedMotion,
  spec,
  onScale,
  backdrop,
}: {
  pointer: RefObject<{ x: number; y: number }>;
  reducedMotion: boolean;
  spec: QualitySpec;
  onScale: (scale: number) => void;
  backdrop: THREE.Texture | null;
}) {
  const ref = useRef<THREE.Mesh>(null);
  const { viewport } = useThree();

  const fit = Math.min(viewport.width, viewport.height);
  const baseScale = THREE.MathUtils.clamp(fit / 5.05, 0.3, 1.02);

  useEffect(() => {
    onScale(baseScale);
  }, [baseScale, onScale]);

  useFrame((state, delta) => {
    const mesh = ref.current;
    if (!mesh) return;
    const p = pointer.current ?? { x: 0, y: 0 };
    const t = state.clock.elapsedTime;

    // 慢速自转，同时柔和地朝鼠标方向转动
    if (!reducedMotion) {
      mesh.rotation.y = t * 0.16 + p.x * 0.72;
      mesh.rotation.x = Math.sin(t * 0.21) * 0.12 - p.y * 0.52;
      mesh.rotation.z = Math.cos(t * 0.17) * 0.07;
    }

    // 基础位置偏向右下角，完全占满角落；在角落附近随鼠标轻轻漂移
    const tx = reducedMotion ? CORNER_OFFSET : CORNER_OFFSET + p.x * 0.22;
    const ty = reducedMotion
      ? -CORNER_OFFSET
      : -CORNER_OFFSET - p.y * 0.22 + Math.sin(t * 0.85) * 0.02;
    mesh.position.x += (tx - mesh.position.x) * Math.min(1, delta * 2.4);
    mesh.position.y += (ty - mesh.position.y) * Math.min(1, delta * 2.4);

    mesh.scale.setScalar(baseScale * (1 + Math.sin(t * 0.6) * 0.012));
  });

  return (
    <mesh ref={ref} position={[0, 0, 0]}>
      <icosahedronGeometry args={[1.32, 0]} />
      <MeshTransmissionMaterial
        transmission={1}
        thickness={0.85}
        roughness={0.02}
        ior={1.7}
        chromaticAberration={0.14}
        anisotropy={0.12}
        distortion={0.08}
        distortionScale={0.3}
        temporalDistortion={0.03}
        envMapIntensity={0.5}
        background={backdrop ?? undefined}
        backside={spec.backside}
        backsideThickness={0.35}
        backsideEnvMapIntensity={0.38}
        samples={spec.samples}
        resolution={spec.resolution}
        color="#ffffff"
        attenuationColor="#d8dee8"
        attenuationDistance={5}
      />
    </mesh>
  );
}

/* -------------------------------------------------------------------------- */
/*  氛围粒子（写深度为无，因此会被景深层当作远景虚化）                          */
/* -------------------------------------------------------------------------- */

function mulberry32(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function Motes({ count, color }: { count: number; color: string }) {
  const ref = useRef<THREE.Points>(null);

  const { positions, speeds } = useMemo(() => {
    const rand = mulberry32(1337);
    const pos = new Float32Array(count * 3);
    const spd = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (rand() - 0.5) * 5.2;
      pos[i * 3 + 1] = (rand() - 0.5) * 5.2;
      pos[i * 3 + 2] = (rand() - 0.5) * 2.4 - 0.6;
      spd[i] = 0.03 + rand() * 0.06;
    }
    return { positions: pos, speeds: spd };
  }, [count]);

  useFrame((_, delta) => {
    const pts = ref.current;
    if (!pts) return;
    const attr = pts.geometry.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      arr[i * 3 + 1] += speeds[i] * delta;
      if (arr[i * 3 + 1] > 2.7) arr[i * 3 + 1] = -2.7;
    }
    attr.needsUpdate = true;
  });

  return (
    <points ref={ref} frustumCulled={false}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
      </bufferGeometry>
      <pointsMaterial
        size={0.034}
        color={color}
        transparent
        opacity={0.5}
        sizeAttenuation
        depthWrite={false}
      />
    </points>
  );
}

/* -------------------------------------------------------------------------- */
/*  场景                                                                       */
/* -------------------------------------------------------------------------- */

const CAMERA_Z = 7;
/** 晶体基础位置偏向右下角（世界单位） */
const CORNER_OFFSET = 1.04;
/** 焦平面：落在晶体前半部，让靠近相机的棱面清晰、向后的棱面逐渐虚化 */
const FOCUS_FACTOR = 0.98;

function Scene({
  pointer,
  reducedMotion,
  spec,
}: {
  pointer: RefObject<{ x: number; y: number }>;
  reducedMotion: boolean;
  spec: QualitySpec;
}) {
  const [scale, setScale] = useState(0.82);
  const handleScale = (value: number) => setScale((prev) => (Math.abs(prev - value) > 0.01 ? value : prev));
  const radius = 1.32 * scale;
  const focus = CAMERA_Z - radius * FOCUS_FACTOR;
  const backdrop = useMemo(() => makeCrystalBackdrop(), []);
  useEffect(() => () => backdrop?.dispose(), [backdrop]);

  return (
    <>
      <Environment resolution={256}>
        <Lightformer intensity={1.4} position={[0, 5, 3]} scale={[4, 1.1, 1]} color="#ffd24a" />
        <Lightformer intensity={1.2} position={[-5, 1, 3]} scale={[1.1, 4, 1]} color="#4f8dff" />
        <Lightformer intensity={1.0} position={[5, -1, 2]} scale={[1.5, 3, 1]} color="#4fe08a" />
        <Lightformer intensity={0.9} position={[0, -4, -2]} scale={[3, 0.9, 1]} color="#ff7468" />
      </Environment>
      <Crystal pointer={pointer} reducedMotion={reducedMotion} spec={spec} onScale={handleScale} backdrop={backdrop} />
      <Motes count={spec.motes} color="#a9aebb" />
      <DepthOfFieldPass focus={focus} curve={1.35} maxBlur={9} />
    </>
  );
}

/* -------------------------------------------------------------------------- */
/*  对外组件                                                                   */
/* -------------------------------------------------------------------------- */

export function PrismCrystal({ className = "" }: { className?: string }) {
  const pointer = useRef({ x: 0, y: 0 });
  const [reducedMotion, setReducedMotion] = useState(false);
  const [quality] = useState<Quality>(() => detectQuality());
  const spec = QUALITY[quality];
  // 占据全屏面积的 1/5，紧贴右下角
  const [side, setSide] = useState(() =>
    typeof window === "undefined" ? 420 : Math.round(Math.sqrt((window.innerWidth * window.innerHeight) / 4.5)),
  );

  useEffect(() => {
    const onResize = () => setSide(Math.round(Math.sqrt((window.innerWidth * window.innerHeight) / 4.5)));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const apply = () => setReducedMotion(mq.matches);
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, []);

  useEffect(() => {
    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      pointer.current.x = event.clientX / window.innerWidth - 0.5;
      pointer.current.y = event.clientY / window.innerHeight - 0.5;
    };
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => window.removeEventListener("pointermove", onMove);
  }, []);

  return (
    <div className={`xa-prism ${className}`} aria-hidden="true" style={{ width: side, height: side }}>
      <Canvas
        dpr={[1, spec.maxDpr]}
        gl={{ alpha: true, antialias: false, powerPreference: "high-performance", premultipliedAlpha: true }}
        camera={{ fov: 40, near: 0.1, far: 60, position: [0, 0, CAMERA_Z] }}
        onCreated={({ gl }) => {
          gl.setClearColor(0x000000, 0);
        }}
      >
        <Scene pointer={pointer} reducedMotion={reducedMotion} spec={spec} />
      </Canvas>
    </div>
  );
}

export default PrismCrystal;
