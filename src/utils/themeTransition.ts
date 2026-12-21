import { useUiStore, type ThemeName } from "../stores/uiStore";
import { applyThemeToAll, getTerminal } from "../services/terminal/registry";
import { resolveTerminalTheme } from "../services/terminal/terminalThemes";
import { cellsToHtml, readSnapshotRows } from "../services/terminal/terminalSnapshot";

/**
 * 全局明暗切换的"圆形遮罩"过场（带界面内容）。
 *
 * 实现方式：**实时克隆 + 圆形裁剪**，不使用 View Transitions、也不铺纯色遮罩。
 * 1. 把当前界面 DOM 克隆一份，套上目标主题的 CSS 变量；
 * 2. 克隆层里的 xterm 区域替换成"可见缓冲区文本"的快照（canvas 无法克隆）；
 * 3. 克隆层以左上角为圆心，`clip-path` 320ms 线性扩大到全屏；
 *    —— 圆内是目标主题的完整界面（有文字），圆外是仍在原主题的真实界面；
 * 4. 扩散结束：同步切换真实主题（含所有 xterm 实例），再 100ms 淡出克隆层。
 *
 * 克隆必须"看起来和当前这一帧完全一样"，否则过场里就会出现状态跳变。
 * 静态 DOM 复制解决不了的四类差异，这里逐一补齐（见下方各函数）：
 * - 滚动位置（`scrollTop` 只能在挂到文档后写，脱离文档时赋值会被裁成 0）；
 * - 表单状态（value / checked / select 的 selectedIndex）；
 * - 交互态（`:hover` / `:focus-visible`：克隆层没有指针，样式会退回未交互态）；
 * - 定时动画（spinner / 脉冲点：克隆会把动画从头播一遍）。
 *
 * 为什么不用 View Transitions：拍新快照时 rAF 被暂停，xterm 的 canvas / WebGL
 * 来不及用新配色重绘，会拍到"新界面里的旧黑色终端"；异步回调里 await rAF
 * 还会让过渡永远不开始。
 *
 * 尊重 `prefers-reduced-motion`；连点会取消上一层克隆。
 */

const REVEAL_DURATION_MS = 320;
const FADE_DURATION_MS = 100;

let pendingTheme: ThemeName | null = null;
let cancelActive: (() => void) | null = null;

/**
 * 全局冻结 CSS transition 的嵌套计数。
 *
 * 为什么整个过场都要冻结，而不只是"读色那一下"：
 * 1. `withTheme()` 临时切主题读色后要还原 `data-theme`；若还原时 transition 已经解冻，
 *    浏览器会把"还原"当成一次变更，给所有带 transition 的元素补播一遍 100ms 渐变
 *    —— 过场刚开始就能看到按钮颜色在跳。
 * 2. 过场结束时 `apply()` 切真实主题，若 transition 未冻结，每个按钮会各自渐变 100ms，
 *    而这 100ms 正好落在克隆层的淡出区间里，看起来就是"大部分按钮闪一下"。
 * 主题切换应当是整体瞬时换色 + 一次圆形揭示，不该有逐元素的颜色动画。
 */
let freezeDepth = 0;

function freezeTransitions(): void {
  freezeDepth += 1;
  document.documentElement.classList.add("xl-theme-freeze");
}

function thawTransitions(): void {
  if (freezeDepth === 0) return;
  freezeDepth -= 1;
  if (freezeDepth > 0) return;
  /* 解冻前先在"冻结"状态下完成一次样式计算：
   * 否则下一次 recalc 会把之前累积的颜色变化当成 transition 起点再播一遍。 */
  void document.documentElement.offsetHeight;
  document.documentElement.classList.remove("xl-theme-freeze");
}

/** 缓存所有 --xl-* 变量名（从样式表收集，避免维护一份手写清单） */
let tokenNames: string[] | null = null;

function collectTokenNames(): string[] {
  if (tokenNames) return tokenNames;
  const names = new Set<string>();
  for (const sheet of Array.from(document.styleSheets)) {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      continue;
    }
    for (const rule of Array.from(rules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      const style = rule.style;
      for (let i = 0; i < style.length; i += 1) {
        const name = style[i];
        if (name.startsWith("--xl-")) names.add(name);
      }
    }
  }
  tokenNames = [...names];
  return tokenNames;
}

/**
 * 临时把 `data-theme` 切到目标主题后读取样式。
 *
 * 必须同时冻结 CSS transition：`.xl-iconbtn`、`.xl-btn` 等都带
 * `transition: background-color 100ms`，切主题会让它们从旧色"渐变"到新色，
 * 此刻 `getComputedStyle` 拿到的是**渐变起点**的旧色——克隆层的 hover 色
 * 因此会错成上一套主题的颜色（正是"按钮闪一下选中态"的来源之一）。
 * 冻结后颜色瞬时生效，读到的是目标主题的最终值。
 *
 * 冻结规则写在 index.css 的 `html.xl-theme-freeze` 下；全程同步完成，
 * 浏览器不会在中间绘制，用户看不到这次"闪切"。
 */
function withTheme<T>(theme: ThemeName, run: () => T): T {
  const root = document.documentElement;
  const previous = root.dataset.theme;
  freezeTransitions();
  root.dataset.theme = theme;
  try {
    return run();
  } finally {
    root.dataset.theme = previous ?? "";
    thawTransitions();
  }
}

/** 读取目标主题的全部 --xl-* 变量值 */
function readThemeTokens(theme: ThemeName): Record<string, string> {
  return withTheme(theme, () => {
    const computed = getComputedStyle(document.documentElement);
    const tokens: Record<string, string> = {};
    for (const name of collectTokenNames()) {
      const value = computed.getPropertyValue(name).trim();
      if (value) tokens[name] = value;
    }
    return tokens;
  });
}

/* ---------------- 结构对应：路径 <-> 节点 ---------------- */

type NodePath = number[];

function pathOf(root: Element, node: Element | null): NodePath | null {
  if (!node) return null;
  const path: NodePath = [];
  let current: Element | null = node;
  while (current && current !== root) {
    const parent: Element | null = current.parentElement;
    if (!parent) return null;
    path.unshift(Array.prototype.indexOf.call(parent.children, current));
    current = parent;
  }
  return current === root ? path : null;
}

function nodeAt(root: Element, path: NodePath): Element | null {
  let current: Element | null = root;
  for (const index of path) {
    if (!current) return null;
    current = current.children[index] ?? null;
  }
  return current;
}

/** 两棵同构树同步遍历（cloneNode 保证子节点顺序一致） */
function walkLockstep(
  source: Element,
  copy: Element,
  visit: (from: Element, to: Element) => void,
): void {
  visit(source, copy);
  const count = Math.min(source.children.length, copy.children.length);
  for (let i = 0; i < count; i += 1) {
    walkLockstep(source.children[i], copy.children[i], visit);
  }
}

/* ---------------- 克隆状态同步 ---------------- */

/** 表单值：cloneNode 只复制 HTML 属性，不复制用户改过的当前值 */
function copyFormState(source: HTMLElement, copy: HTMLElement): void {
  walkLockstep(source, copy, (from, to) => {
    if (from instanceof HTMLInputElement && to instanceof HTMLInputElement) {
      to.value = from.value;
      to.checked = from.checked;
      to.indeterminate = from.indeterminate;
    } else if (
      from instanceof HTMLTextAreaElement &&
      to instanceof HTMLTextAreaElement
    ) {
      to.value = from.value;
    } else if (
      from instanceof HTMLSelectElement &&
      to instanceof HTMLSelectElement
    ) {
      to.selectedIndex = from.selectedIndex;
    }
  });
}

/**
 * 滚动位置。
 * 必须在克隆层挂到文档之后调用：脱离文档的元素没有滚动盒，
 * `scrollTop` 赋值会被直接丢弃（0），这正是"AI 面板消息跳回第一条"的原因。
 */
function copyScrollState(source: HTMLElement, copy: HTMLElement): void {
  walkLockstep(source, copy, (from, to) => {
    if (!(from instanceof HTMLElement) || !(to instanceof HTMLElement)) return;
    if (to.scrollTop !== from.scrollTop) to.scrollTop = from.scrollTop;
    if (to.scrollLeft !== from.scrollLeft) to.scrollLeft = from.scrollLeft;
  });
}

/**
 * 交互态（`:hover` / `:focus-visible`）的复刻。
 *
 * 克隆层是 `pointer-events: none` + `inert` 的，指针永远落不到它身上，
 * 于是"当前被 hover 的按钮"在克隆里会退回未 hover 的样式：
 * 侧栏开关这类按钮 hover 色比 `is-active` 色更亮，过场里就会看到
 * "按钮突然变成选中态、过完又变回来"的闪跳。
 *
 * 解决办法：把真实的 hover / focus 链在**目标主题**下解析成具体颜色，
 * 以 inline style 打到克隆的对应节点上（inline 优先级高于原规则）。
 *
 * 读属性用直读（`cs.color`）而不是 `getPropertyValue("color")`：
 * 后者要按 CSS 语法序列化查表，几百个节点 × 十几个属性会明显拖慢首帧。
 */
const VISUAL_PROPS: Array<[string, (cs: CSSStyleDeclaration) => string]> = [
  ["background-color", (cs) => cs.backgroundColor],
  ["background-image", (cs) => cs.backgroundImage],
  ["border-top-color", (cs) => cs.borderTopColor],
  ["border-right-color", (cs) => cs.borderRightColor],
  ["border-bottom-color", (cs) => cs.borderBottomColor],
  ["border-left-color", (cs) => cs.borderLeftColor],
  ["box-shadow", (cs) => cs.boxShadow],
  ["color", (cs) => cs.color],
  ["outline-color", (cs) => cs.outlineColor],
  ["outline-offset", (cs) => cs.outlineOffset],
  ["outline-style", (cs) => cs.outlineStyle],
  ["outline-width", (cs) => cs.outlineWidth],
  /* 显隐类交互：`.xl-server-row:hover .xl-server-row__more{opacity:1}` 这类规则
   * 只改 opacity / visibility，漏掉它们等于把这些图标藏起来 */
  ["opacity", (cs) => cs.opacity],
  ["visibility", (cs) => cs.visibility],
  ["text-decoration-color", (cs) => cs.textDecorationColor],
];

interface VisualPatch {
  path: NodePath;
  styles: Array<[string, string]>;
}

/**
 * 当前处于 hover 的元素链。
 * 用 `:hover` 选择器直接问浏览器，而不是自己算指针坐标：
 * tooltip 之类的浮层会盖住指针，坐标法会算错命中目标，`:hover` 不会。
 */
function hoveredChain(workbench: HTMLElement): HTMLElement[] {
  return Array.from(workbench.querySelectorAll<HTMLElement>(":hover"));
}

/** 当前焦点链（`:focus-visible` 的 outline 只画在获得焦点的那一个上，链一起复制更稳） */
function focusedChain(workbench: HTMLElement): HTMLElement[] {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return [];
  if (!workbench.contains(active)) return [];
  const chain: HTMLElement[] = [];
  let current: Element | null = active;
  while (current && current !== workbench) {
    if (current instanceof HTMLElement) chain.push(current);
    current = current.parentElement;
  }
  return chain;
}

/** 交互态补丁的节点上限：一次切换最多给这么多节点写 inline 样式，控制耗时 */
const VISUAL_BUDGET = 400;

/**
 * 收集需要复刻交互态的元素：指针 hover 链、焦点链，以及它们的浅层子树。
 *
 * 为什么要带子树：不少交互样式是"父级 hover 控制子级"，
 * 例如 `.xl-server-row:hover .xl-server-row__more{opacity:1}`、
 * `.xl-tab:hover .xl-tab__close`。子级自己不匹配 `:hover`，
 * 只补父级会让这些图标/按钮在过场里先消失再出现，同样是闪烁。
 *
 * 从最深的元素向外收集，保证预算先花在最贴近指针的那一块。
 */
function interactiveTargets(workbench: HTMLElement): HTMLElement[] {
  const hovered = hoveredChain(workbench);
  const targets = new Set<HTMLElement>();
  const budget = { left: VISUAL_BUDGET };

  const collect = (root: HTMLElement, maxDepth: number, depth = 0) => {
    if (budget.left <= 0 || depth > maxDepth) return;
    if (!targets.has(root)) {
      targets.add(root);
      budget.left -= 1;
    }
    for (const child of Array.from(root.children)) {
      if (budget.left <= 0) return;
      if (child instanceof HTMLElement) collect(child, maxDepth, depth + 1);
    }
  };

  /* hover 链按文档序（祖先在前），倒序即"最贴近指针的优先" */
  for (const element of [...hovered].reverse()) collect(element, 3);
  for (const element of focusedChain(workbench)) collect(element, 2);
  return [...targets];
}

function readVisualPatches(
  workbench: HTMLElement,
  theme: ThemeName,
): VisualPatch[] {
  const targets = interactiveTargets(workbench);
  if (targets.length === 0) return [];

  return withTheme(theme, () => {
    const patches: VisualPatch[] = [];
    for (const target of targets) {
      const path = pathOf(workbench, target);
      if (!path) continue;
      const computed = getComputedStyle(target);
      const styles: Array<[string, string]> = [];
      for (const [prop, read] of VISUAL_PROPS) {
        const value = read(computed);
        if (value) styles.push([prop, value]);
      }
      patches.push({ path, styles });
    }
    return patches;
  });
}

function applyVisualPatches(clone: HTMLElement, patches: VisualPatch[]): void {
  for (const patch of patches) {
    const node = nodeAt(clone, patch.path);
    if (!(node instanceof HTMLElement)) continue;
    for (const [prop, value] of patch.styles) {
      node.style.setProperty(prop, value);
    }
  }
}

/**
 * 正在跑的 CSS 动画（spinner、脉冲点、骨架屏）在克隆里会从 0 重播，
 * 用负 `animation-delay` 把它们对齐到当前相位。
 */
function alignAnimations(source: HTMLElement, copy: HTMLElement): void {
  const get = (
    source as unknown as {
      getAnimations?: (options?: { subtree?: boolean }) => Animation[];
    }
  ).getAnimations;
  if (typeof get !== "function") return;

  let animations: Animation[];
  try {
    animations = get.call(source, { subtree: true });
  } catch {
    return;
  }

  const seen = new Set<Element>();
  for (const animation of animations) {
    if (!("animationName" in animation)) continue;
    const target = (animation.effect as KeyframeEffect | null)?.target;
    if (!(target instanceof Element) || seen.has(target)) continue;
    seen.add(target);
    const path = pathOf(source, target);
    if (!path) continue;
    const node = nodeAt(copy, path);
    if (!(node instanceof HTMLElement)) continue;
    const time = Number(animation.currentTime ?? 0);
    if (!Number.isFinite(time) || time <= 0) continue;
    node.style.animationDelay = `${-time}ms`;
  }
}

/* ---------------- 终端文本快照 ---------------- */

/**
 * 把克隆层里的 xterm 画布替换成文本快照。
 * 必须等克隆层挂到文档之后调用：需要读 `.xterm-screen` 的真实几何，
 * 才能让文字与光标的落点跟真终端逐像素对齐。
 */
function snapshotTerminals(clone: HTMLElement, appearance: ThemeName): void {
  const terminals = Array.from(
    clone.querySelectorAll<HTMLElement>(".xl-terminal[data-tab-id]"),
  );
  const themeId = useUiStore.getState().settings.terminalTheme;

  for (const terminal of terminals) {
    const tabId = terminal.dataset.tabId;
    if (!tabId) continue;
    const engine = getTerminal(tabId);
    const screen = terminal.querySelector<HTMLElement>(".xterm-screen");
    if (!engine || !screen) continue;

    /* 克隆层要展示"切换后"的样子：配色按目标外观解析 */
    const theme = resolveTerminalTheme(themeId, appearance);
    const hostRect = terminal.getBoundingClientRect();
    const screenRect = screen.getBoundingClientRect();
    if (screenRect.width <= 0 || screenRect.height <= 0) continue;

    const cols = engine.term.cols;
    const rows = engine.term.rows;
    const cellWidth = screenRect.width / cols;
    const cellHeight = screenRect.height / rows;
    const fontSize = engine.term.options.fontSize ?? 14;
    const fontFamily = engine.term.options.fontFamily ?? "monospace";
    const letterSpacing = engine.term.options.letterSpacing ?? 0;
    const left = screenRect.left - hostRect.left;
    const top = screenRect.top - hostRect.top;

    const buffer = engine.term.buffer.active;
    const snapshot = readSnapshotRows(engine.term, theme);
    const cursorRow = buffer.cursorY - buffer.viewportY;
    const cursorVisible =
      cursorRow >= 0 && cursorRow < rows && buffer.cursorX < cols;

    /* 光标那一格交给色块绘制，文本里挖空，避免字符重叠 */
    let cursorChar = " ";
    if (cursorVisible) {
      const row = snapshot[cursorRow] ?? [];
      const cell = row[buffer.cursorX];
      if (cell) {
        cursorChar = cell.text;
        row[buffer.cursorX] = { ...cell, text: " " };
      }
    }

    terminal.style.background = theme.background ?? "transparent";

    const pre = document.createElement("pre");
    pre.className = "xl-theme-reveal-terminal";
    pre.innerHTML = cellsToHtml(snapshot);
    pre.style.cssText = [
      "position:absolute",
      `left:${left}px`,
      `top:${top}px`,
      `width:${screenRect.width}px`,
      `height:${screenRect.height}px`,
      "margin:0",
      "padding:0",
      "overflow:hidden",
      "white-space:pre",
      "font-kerning:none",
      "font-variant-ligatures:none",
      `font-family:${fontFamily}`,
      `font-size:${fontSize}px`,
      `line-height:${cellHeight}px`,
      `letter-spacing:${letterSpacing}px`,
      `color:${theme.foreground ?? "inherit"}`,
      `background-color:${theme.background ?? "transparent"}`,
    ].join(";");

    terminal.replaceChildren(pre);

    if (!cursorVisible || !theme.cursor) continue;

    const caret = document.createElement("span");
    caret.className = "xl-theme-reveal-caret";
    caret.textContent = cursorChar === " " ? "" : cursorChar;
    /* 相对 <pre> 定位：pre 已经是绝对定位元素，天然是包含块 */
    caret.style.cssText = [
      "position:absolute",
      `left:${buffer.cursorX * cellWidth}px`,
      `top:${cursorRow * cellHeight}px`,
      `width:${cellWidth}px`,
      `height:${cellHeight}px`,
      "overflow:hidden",
      "white-space:pre",
      `font-family:${fontFamily}`,
      `font-size:${fontSize}px`,
      `line-height:${cellHeight}px`,
      `letter-spacing:${letterSpacing}px`,
      `background-color:${theme.cursor}`,
      `color:${theme.cursorAccent ?? theme.background ?? "inherit"}`,
    ].join(";");
    pre.appendChild(caret);
  }
}

/* ---------------- 对外入口 ---------------- */

export function switchThemeWithReveal(next?: ThemeName): void {
  const ui = useUiStore.getState();
  const baseline = pendingTheme ?? ui.theme;
  const target: ThemeName =
    next ?? (baseline === "dark-modern" ? "light-modern" : "dark-modern");
  if (target === baseline) return;

  const apply = () => {
    pendingTheme = null;
    useUiStore.getState().setTheme(target);
    /* xterm 不是 CSS 渲染：在克隆层淡出前同步换色 */
    applyThemeToAll(target);
  };

  const reduceMotion =
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const workbench = document.querySelector<HTMLElement>(".xl-workbench");
  /* 对话框 / 命令面板打开时不做克隆：避免把模态层复制一份造成重影 */
  const hasModal = Boolean(document.querySelector(".xl-backdrop"));
  if (reduceMotion || !workbench || hasModal) {
    cancelActive?.();
    apply();
    return;
  }

  cancelActive?.();
  pendingTheme = target;
  /* 从点击到克隆层移除的整段时间都禁掉逐元素过渡（见 freezeDepth 注释） */
  freezeTransitions();

  const tokens = readThemeTokens(target);
  const patches = readVisualPatches(workbench, target);

  const clone = workbench.cloneNode(true) as HTMLElement;
  for (const [name, value] of Object.entries(tokens)) {
    clone.style.setProperty(name, value);
  }
  clone.style.colorScheme = target === "dark-modern" ? "dark" : "light";
  clone.classList.add("xl-theme-reveal-layer");
  clone.setAttribute("aria-hidden", "true");
  clone.inert = true;
  /* 先裁到 0：万一浏览器在动画生效前多画一帧，也不会整屏闪一下新主题 */
  clone.style.clipPath = "circle(0px at 0px 0px)";

  copyFormState(workbench, clone);
  document.body.appendChild(clone);

  /* 挂到文档后才有滚动盒与几何：先强制一次布局，再写回滚动位置 */
  void clone.offsetHeight;
  copyScrollState(workbench, clone);
  alignAnimations(workbench, clone);
  /* 交互态补丁必须赶在终端快照之前：快照会替换终端子树，
   * 那之后按路径定位会落到错误节点上（把 hover 样式写到 pre 里的 span 上）。 */
  applyVisualPatches(clone, patches);
  snapshotTerminals(clone, target);

  const radius = Math.hypot(window.innerWidth, window.innerHeight);
  const expand = clone.animate(
    [
      { clipPath: "circle(0px at 0px 0px)" },
      { clipPath: `circle(${radius}px at 0px 0px)` },
    ],
    { duration: REVEAL_DURATION_MS, easing: "linear", fill: "forwards" },
  );

  let settled = false;
  let removed = false;
  let fallbackTimer = 0;
  let fadeTimer = 0;

  const removeLayer = () => {
    if (removed) return;
    removed = true;
    window.clearTimeout(fadeTimer);
    clone.remove();
    thawTransitions();
    if (cancelActive === cancelSelf) cancelActive = null;
  };

  const finish = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(fallbackTimer);
    apply();
    const fade = clone.animate(
      [{ opacity: 1 }, { opacity: 0 }],
      { duration: FADE_DURATION_MS, easing: "linear", fill: "forwards" },
    );
    fade.finished.then(removeLayer, removeLayer);
    /* 后台标签页里 WAAPI 的 finished 可能一直不兑现，不能让冻结状态泄漏 */
    fadeTimer = window.setTimeout(removeLayer, FADE_DURATION_MS + 120);
  };

  const cancelSelf = () => {
    if (settled) return;
    settled = true;
    window.clearTimeout(fallbackTimer);
    pendingTheme = null;
    expand.cancel();
    removeLayer();
  };
  cancelActive = cancelSelf;

  expand.finished.then(finish, finish);
  /* 后台标签页暂停动画时兜底，避免主题永远不切换 */
  fallbackTimer = window.setTimeout(finish, REVEAL_DURATION_MS + 80);

  /* 字体度量 / 换行在首帧后才稳定，再确认一次滚动位置（同一帧内完成，不会看到跳动） */
  window.requestAnimationFrame(() => {
    if (settled) return;
    copyScrollState(workbench, clone);
  });
}
