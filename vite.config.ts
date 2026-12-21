import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
// @ts-expect-error type error without @types/node package
import process from "node:process";
import packageJson from "./package.json";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },

  /* 只把 index.html 当依赖扫描入口：vendor/ 下是参考源码（含 vscode 全量 TS），
   * 误扫会拖慢启动并报 "monaco-editor-core could not be resolved"。 */
  optimizeDeps: {
    entries: ["index.html"],
  },

  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
  },

  /*
   * 分包：应用代码（窗口 / 分屏骨架）与三方库分块输出，改动 UI 时不作废
   * vendor 缓存；设置对话框与连接表单已由 MainView 动态 import，会各自成块。
   * 分组用 rolldown 的 codeSplitting.groups（manualChunks 的对象形式已废弃）。
   */
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: "react", test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: "xterm", test: /node_modules[\\/]@xterm[\\/]/, priority: 30 },
            { name: "markdown", test: /node_modules[\\/](marked|dompurify)[\\/]/, priority: 30 },
            { name: "vendor", test: /node_modules[\\/]/, priority: 10 },
          ],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
        protocol: "ws",
        host,
        port: 1421,
      }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**", "**/vendor/**"],
    },
  },
}));
