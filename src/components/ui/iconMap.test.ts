import { describe, expect, it } from "vitest";
import { hasIcon, ICON_MAP } from "./Icon";

describe("Icon 语义映射", () => {
  it("工程里出现过的语义名都有对应图形", () => {
    const used = [
      "add",
      "arrow-down",
      "arrow-up",
      "check",
      "chevron-down",
      "chevron-right",
      "chip",
      "circle-slash",
      "cloud-upload",
      "clippy",
      "close",
      "code",
      "color-mode",
      "copy",
      "debug-restart",
      "debug-stop",
      "edit",
      "ellipsis",
      "error",
      "files",
      "gear",
      "history",
      "info",
      "key",
      "layout-sidebar-left",
      "layout-sidebar-right",
      "link",
      "list-unordered",
      "loading",
      "mic",
      "organization",
      "output",
      "pass",
      "pass-filled",
      "pin",
      "play",
      "plug",
      "question",
      "refresh",
      "remote",
      "screen-normal",
      "search",
      "send",
      "server",
      "server-process",
      "settings-gear",
      "shield",
      "sparkle",
      "split-horizontal",
      "split-vertical",
      "symbol-color",
      "terminal",
      "tools",
      "trash",
      "unfold",
      "unlock",
      "warning",
      "zap",
      "zoom-in",
      "zoom-out",
      "user",
      "logout",
      "lock",
      "bug",
      "eye",
      "eye-off",
    ];
    const missing = used.filter((name) => !hasIcon(name));
    expect(missing).toEqual([]);
  });

  it("兼容带 codicon- 前缀的旧名字", () => {
    expect(hasIcon("codicon-terminal")).toBe(true);
    expect(ICON_MAP.terminal).toBeDefined();
  });

  it("未知名字落到兜底图形而不是抛错", () => {
    expect(hasIcon("not-a-real-icon")).toBe(false);
  });
});
