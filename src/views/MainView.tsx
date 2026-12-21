import { Suspense, lazy, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { ActivityBar } from "../components/activitybar/ActivityBar";
import { AiPanel } from "../components/ai/AiPanel";
import { CommandPalette } from "../components/command/CommandPalette";
import { FullAccessDialog } from "../components/ai/FullAccessDialog";
import { Sidebar } from "../components/sidebar/Sidebar";
import { StatusBar } from "../components/statusbar/StatusBar";
import { TitleBar } from "../components/titlebar/TitleBar";
import { ConfirmDialog, ContextMenuGuard, Sash } from "../components/ui";
import { Workspace } from "../components/workspace/Workspace";
import { useElementSize } from "../hooks/useElementSize";
import { useTerminalStore } from "../stores/terminalStore";
import {
  AUX_DEFAULT,
  AUX_MIN,
  SIDEBAR_DEFAULT,
  SIDEBAR_MIN,
  useUiStore,
} from "../stores/uiStore";
import { runCommand } from "../utils/commands";
import { matchShortcut, type ShortcutId } from "../utils/shortcutKeys";
import {
  EDITOR_MIN_WIDTH,
  layoutWorkbench,
  maxPartWidth,
  resizeWorkbench,
  workbenchSashState,
  type WorkbenchMetrics,
} from "../utils/workbenchLayout";
import "./MainView.css";

/* 两个对话框都只在打开时才挂载：拆成独立 chunk，主包（窗口/分屏骨架）不为
 * 设置分区、连接表单付首次解析成本。 */
const SettingsDialog = lazy(() =>
  import("../components/settings/SettingsDialog").then((module) => ({
    default: module.SettingsDialog,
  })),
);
import { ExecDialog } from "../components/exec/ExecDialog";

const ServerForm = lazy(() =>
  import("../components/sidebar/ServerForm").then((module) => ({
    default: module.ServerForm,
  })),
);

/**
 * 工作台三区：ActivityBar + 侧栏 + 编辑器区 + AI 辅助栏。
 *
 * 尺寸与挤压完全交给 utils/workbenchLayout.ts（SplitView 算法的移植）：
 * - 侧栏 / 辅助栏 最小 170，编辑器区最小 220（VS Code 同款常量）；
 * - 拖 sash 时编辑器区先让位，编辑器到 220 后再级联压邻居，拖到极限即停；
 * - 磁吸折叠：拖到“半个最小尺寸”以内就收起，从折叠手柄外拖过同一阈值就恢复
 *   （侧栏 / 辅助栏在 VS Code 里都是 `snap: true`，对应 resize() 的 snapBefore/snapAfter）；
 * - store 里只存用户选定的宽度，挤压后的临时尺寸不写回，所以窗口再变宽时
 *   侧栏 / AI 栏会回弹到原宽度（而编辑器区吃剩余空间）。
 */
export function MainView() {
  const sidebarVisible = useUiStore((state) => state.sidebarVisible);
  const sidebarWidth = useUiStore((state) => state.sidebarWidth);
  const setSidebarWidth = useUiStore((state) => state.setSidebarWidth);
  const auxVisible = useUiStore((state) => state.auxVisible);
  const auxWidth = useUiStore((state) => state.auxWidth);
  const setAuxWidth = useUiStore((state) => state.setAuxWidth);
  const overlayKind = useUiStore((state) => state.overlay);
  const { ref: bodyRef, width: bodyWidth } = useElementSize<HTMLDivElement>();

  /** store 里的宽度是“用户期望宽度”，挤压出来的临时尺寸不会写回去 */

  /**
   * 按当前视口从期望宽度重新布局。窗口尺寸或面板显隐一变就走这条路，
   * 于是被挤压过的侧栏 / AI 栏在窗口变宽时能回弹到原宽度。
   */
  const derived = useMemo(
    () =>
      layoutWorkbench(bodyWidth, {
        sidebarVisible,
        auxVisible,
        sidebarWidth,
        auxWidth,
      }),
    [bodyWidth, sidebarVisible, auxVisible, sidebarWidth, auxWidth],
  );

  /**
   * 拖 sash 级联出来的尺寸会变成“当前屏上的真相”（VS Code 把尺寸存在 SplitView 里），
   * 在视口与期望宽度都没变的前提下优先用它，否则松手时邻居会被重新布局弹回去。
   */
  const [snapshot, setSnapshot] = useState<{
    key: string;
    desired: string;
    metrics: WorkbenchMetrics;
  } | null>(null);
  const viewportKey = `${bodyWidth}|${sidebarVisible}|${auxVisible}`;
  const desiredKey = `${sidebarWidth}|${auxWidth}`;

  /**
   * 视口一变，拖拽快照立即作废。否则窗口变宽回弹后缩回原宽度，会因为
   * `viewportKey` 再次相等而复活挤压时的旧尺寸（例如 AI 栏又变回 170）。
   * 在渲染期丢弃（React 会立刻以新状态重跑本次渲染），避免先画一帧旧尺寸。
   */
  const viewportRef = useRef(viewportKey);
  if (viewportRef.current !== viewportKey) {
    viewportRef.current = viewportKey;
    if (snapshot) setSnapshot(null);
  }

  const metrics =
    snapshot && snapshot.key === viewportKey && snapshot.desired === desiredKey
      ? snapshot.metrics
      : derived;

  /**
   * 最近一次 sash 级联的结果。pointermove 属于连续事件，React 可能把它的
   * 状态更新推迟到下一帧，于是 pointerup 触发时本帧的 `metrics` 还停在拖拽起点
   * 的值——落库会写成旧宽度（拖完松手面板不回位）。这里在计算处直接留底。
   */
  const liveMetricsRef = useRef<WorkbenchMetrics | null>(null);

  /**
   * 侧栏 / AI 栏 sash 可以拖到“其余部分全部到最小尺寸”的位置为止
   * （SplitView.onSashStart 的 maxDelta 等价物）；折叠态下 metrics 里没有该项，
   * 用一个与展开时同口径的上限兜底。
   */
  const sidebarMax = sidebarVisible
    ? Math.max(SIDEBAR_DEFAULT, maxPartWidth(metrics, "sidebar"))
    : Math.max(
      SIDEBAR_DEFAULT,
      metrics.available - (auxVisible ? metrics.aux : 0) - EDITOR_MIN_WIDTH,
    );
  const auxMax = auxVisible
    ? Math.max(AUX_DEFAULT, maxPartWidth(metrics, "aux"))
    : Math.max(
      AUX_DEFAULT,
      metrics.available - (sidebarVisible ? metrics.sidebar : 0) - EDITOR_MIN_WIDTH,
    );

  /** sash 到了极限就换成单向箭头光标（VS Code SashState.Enabled → AtMinimum / AtMaximum） */
  const sidebarSashState = workbenchSashState(metrics, "sidebar");
  const auxSashState = workbenchSashState(metrics, "aux");

  const applyResize = (part: "sidebar" | "aux", next: number, live = false) => {
    /* 可见性从 store 现读：磁吸恢复时 onExpand 与本帧 onChange 在同一个指针事件里，
     * props 还是“隐藏”那一版，用 props 会把恢复后的第一次尺寸当成折叠态丢掉，
     * 松手落库就会写成收起前的 170。 */
    const ui = useUiStore.getState();
    const visible = part === "sidebar" ? ui.sidebarVisible : ui.auxVisible;
    const result = resizeWorkbench(metrics, part, next);

    /* 隐藏态，或“磁刚唤起、当前布局里还没有它的槽位”：尺寸直接作为期望值落库，
     * 下一帧 layoutWorkbench 就会带上它。live 帧（折叠过程中的中间帧）不写库，
     * 避免拖拽中间量变成新的期望宽度。 */
    if (!visible || !result) {
      if (!live) {
        if (part === "sidebar") setSidebarWidth(next);
        else setAuxWidth(next);
      }
      /* 没有可用的级联结果：清掉，避免松手时把收起前的旧尺寸写回 store */
      liveMetricsRef.current = null;
      setSnapshot(null);
      return;
    }

    /* 只把被拖拽的那一侧写回 store（用户期望宽度）；另一侧只作为“当前尺寸”
     * 留在快照里。这样邻居被挤压后不会变成它的新期望值，窗口变宽时能回弹。
     *
     * 拖拽中间帧（live）只更新快照：zustand persist 每次 set 都会同步写
     * localStorage，逐帧回写会让一次拖拽变成几十次串行 IO（SplitView 也是
     * 拖拽期间只在内存里改尺寸，onDidSashEnd 才回写布局）。
     *
     * 中间帧的快照 desired 必须填「当前期望值」而不是拖拽结果：store 还没变，
     * 填结果会让本帧就被判定为过期快照而丢弃，面板不跟手。
     */
    if (!live) {
      if (part === "sidebar") setSidebarWidth(result.sidebar);
      else setAuxWidth(result.aux);
    }
    liveMetricsRef.current = result;
    setSnapshot({
      key: viewportKey,
      desired: live
        ? `${sidebarWidth}|${auxWidth}`
        : `${part === "sidebar" ? result.sidebar : sidebarWidth}|${part === "aux" ? result.aux : auxWidth}`,
      metrics: result,
    });
  };

  /**
   * 拖拽结束：把最终尺寸写成新的期望宽度，并把快照的 desired 同步成落库后的值
   * （否则下一次渲染会因 desiredKey 变化而丢弃快照，把邻居从挤压态弹回去）。
   */
  const commitResize = (part: "sidebar" | "aux") => {
    const ui = useUiStore.getState();
    const latest = liveMetricsRef.current;
    liveMetricsRef.current = null;
    if (part === "sidebar") {
      if (!ui.sidebarVisible) return;
      /* 磁吸唤起那一帧走的是“没有槽位”分支（store 已经写了请求宽度），
       * 此时没有级联结果，就沿用 store 里刚写进去的值。 */
      ui.setSidebarWidth(latest ? latest.sidebar : ui.sidebarWidth);
    } else {
      if (!ui.auxVisible) return;
      ui.setAuxWidth(latest ? latest.aux : ui.auxWidth);
    }
    const after = useUiStore.getState();
    setSnapshot((prev) =>
      prev && prev.key === viewportKey
        ? { ...prev, desired: `${after.sidebarWidth}|${after.auxWidth}` }
        : prev,
    );
  };

  useEffect(() => {
    /** 快捷键执行：window 与终端内核（xl:shortcut）共用 */
    const execute = (id: ShortcutId) => {
      const ui = useUiStore.getState();
      switch (id) {
        case "command-palette":
          ui.openOverlay("command");
          break;
        case "settings":
          ui.openOverlay("settings");
          break;
        case "toggle-sidebar":
          ui.toggleSidebar();
          break;
        case "toggle-aux":
          ui.toggleAux();
          break;
        case "show-servers":
          ui.setActivity("servers");
          ui.setSidebarVisible(true);
          break;
        case "show-quick-commands":
          ui.setActivity("commands");
          ui.setSidebarVisible(true);
          break;
        case "new-terminal":
          runCommand("terminal.new-tab");
          break;
        case "close-terminal":
          runCommand("terminal.close-tab");
          break;
        case "split-right":
          runCommand("terminal.split-right");
          break;
        case "split-down":
          runCommand("terminal.split-down");
          break;
        case "focus-terminal":
          runCommand("view.focus-terminal");
          break;
        case "next-tab":
          useTerminalStore.getState().cycleTab(1);
          break;
        case "prev-tab":
          useTerminalStore.getState().cycleTab(-1);
          break;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        const ui = useUiStore.getState();
        if (ui.overlay === "command") {
          event.preventDefault();
          ui.closeOverlay();
        }
        // 设置 / 连接表单自行处理 Esc（含脏数据与主题回滚）
        return;
      }

      const id = matchShortcut(event);
      if (!id) return;
      event.preventDefault();
      execute(id);
    };

    /* 终端内核命中快捷键后不会冒泡到 window，这里接收它转发的语义事件 */
    const onShortcut = (event: Event) => {
      const detail = (event as CustomEvent<ShortcutId>).detail;
      if (detail) execute(detail);
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("xl:shortcut", onShortcut);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("xl:shortcut", onShortcut);
    };
  }, []);

  return (
    <div className="xl-workbench">
      <TitleBar />

      <div
        className="xl-workbench__body"
        ref={bodyRef}
        /* 三区宽度以 CSS 变量下发（VS Code 也是直接给 part 容器写 style）：
         * 拖拽时侧栏/AI 栏只改宽度、不重建内容，聊天列表与服务器列表不参与逐帧渲染。 */
        style={
          {
            "--xl-sidebar-w": `${Math.round(metrics.sidebar)}px`,
            "--xl-aux-w": `${Math.round(metrics.aux)}px`,
          } as CSSProperties
        }
      >
        <ActivityBar />

        {sidebarVisible && <Sidebar />}

        {/* 左：同一条 sash 跨折叠态常驻挂载——面板隐藏后它就是贴在 ActivityBar 右缘的手柄，
         * 拖拽会话不中断；向外拖过半个最小宽度即磁吸恢复。 */}
        <Sash
          value={Math.round(metrics.sidebar) || sidebarWidth}
          min={SIDEBAR_MIN}
          max={sidebarMax}
          direction={1}
          collapsed={!sidebarVisible}
          onChange={(next, live) => applyResize("sidebar", next, live)}
          onEnd={() => commitResize("sidebar")}
          onReset={() => setSidebarWidth(SIDEBAR_DEFAULT)}
          state={sidebarSashState}
          label="调整主侧栏宽度"
          onExpand={() => useUiStore.getState().setSidebarVisible(true)}
          onCollapse={() => useUiStore.getState().setSidebarVisible(false)}
        />

        <Workspace />

        {/* 右：与左侧同理，sash 永远挂载，折叠后即为边缘手柄 */}
        <Sash
          value={Math.round(metrics.aux) || auxWidth}
          min={AUX_MIN}
          max={auxMax}
          direction={-1}
          collapsed={!auxVisible}
          onChange={(next, live) => applyResize("aux", next, live)}
          onEnd={() => commitResize("aux")}
          onReset={() => setAuxWidth(AUX_DEFAULT)}
          state={auxSashState}
          label="调整 AI 面板宽度"
          onExpand={() => useUiStore.getState().setAuxVisible(true)}
          onCollapse={() => useUiStore.getState().setAuxVisible(false)}
        />

        {auxVisible && <AiPanel />}
      </div>

      <StatusBar />

      <ContextMenuGuard />
      {/* 连接表单在 ConfirmDialog 之前：同为 fixed 遮罩，后渲染者在上层，
       * “放弃未保存修改”的确认框必须盖在表单上 */}
      <Suspense fallback={null}>
        {overlayKind === "server-form" && <ServerForm />}
        <ExecDialog />
      </Suspense>
      <ConfirmDialog />
      <CommandPalette />
      <Suspense fallback={null}>
        {overlayKind === "settings" && <SettingsDialog />}
      </Suspense>
      {/* 放在设置对话框之后：从设置里触发时也要盖在它上面 */}
      <FullAccessDialog />
    </div>
  );
}
