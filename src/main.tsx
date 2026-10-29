import React from "react";
import ReactDOM from "react-dom/client";
import { useUiStore } from "./stores/uiStore";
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

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
