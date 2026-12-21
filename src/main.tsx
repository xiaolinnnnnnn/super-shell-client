import React from "react";
import ReactDOM from "react-dom/client";
/* SF Pro / 苹方仅靠系统字体栈命中（macOS）；Windows 使用随应用打包的开源平替（OFL）：
 * Inter（英文/数字）与 Noto Sans SC（中文，思源黑体） */
import "@fontsource-variable/inter";
import "@fontsource-variable/noto-sans-sc";
import { startFrontendBoot } from "./stores/frontendBootStore";
import { useApprovalStore } from "./stores/approvalStore";
import { useChatStore } from "./stores/chatStore";
import { useExecStore } from "./stores/execStore";
import { useServerStore } from "./stores/serverStore";
import { useTerminalStore } from "./stores/terminalStore";
import { useUiStore } from "./stores/uiStore";
import { isTauri } from "./utils/tauriWindow";
import App from "./App";

/**
 * 主题属性必须在首帧渲染前写入，并在 store 变更时同步更新：
 * 终端（TerminalPane）的 effect 早于父组件执行，若等到 App 的 effect
 * 再写 data-theme，xterm 会读到上一套主题的 CSS 变量（切换滞后一档）。
 */
function applyTheme(theme: string) {
  document.documentElement.dataset.theme = theme;
}

applyTheme(useUiStore.getState().theme);
useUiStore.subscribe((state, previous) => {
  if (state.theme !== previous.theme) applyTheme(state.theme);
});

/**
 * 开发期把 store 挂到 window，供 CDP 断言脚本准备状态与读回真值。
 * 只认入口这一处引用：Vite 的 HMR 会给改过的模块加 `?t=` 后缀，脚本里
 * 直接 `import("/src/stores/x.ts")` 拿到的是第二个实例，改了状态界面不动。
 */
if (import.meta.env.DEV) {
  Object.assign(window, {
    __U: useUiStore,
    __T: useTerminalStore,
    __C: useChatStore,
    __S: useServerStore,
    __A: useApprovalStore,
    __X: useExecStore,
  });
}

/**
 * 启动顺序：
 * - 桌面端先渲染启动页，再异步执行前端初始化（双级缓存对齐、store 水合、恢复草稿），
 *   这样启动页能真实展示“正在初始化前端”，随后接续内置后端启动阶段；
 * - 浏览器开发模式保持初始化完成后渲染。
 */
const container = document.getElementById("root") as HTMLElement;

async function boot() {
  const root = ReactDOM.createRoot(container);
  const render = () => {
    root.render(
      <React.StrictMode>
        <App />
      </React.StrictMode>,
    );
  };

  if (isTauri) {
    render();
    void startFrontendBoot();
    return;
  }

  await startFrontendBoot();
  applyTheme(useUiStore.getState().theme);
  render();
}

void boot();
