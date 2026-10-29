import { useEffect, useState } from "react";
import { toast } from "../../stores/toastStore";
import { terminalHandles } from "../workspace/terminalRegistry";
import { Menu, type MenuEntry } from "./Menu";

/**
 * 全局右键策略（§4.9）：阻断浏览器 / WebView2 的原生上下文菜单，
 * 只在「终端区域」与「输入区」提供应用内自建菜单，其余区域右键无菜单。
 *
 * 监听挂在 document 冒泡阶段：React 19 把事件绑定在 root 容器上，
 * 因此组件内已 preventDefault 的右键（服务器行、标签页等应用内菜单）
 * 会先执行并被 defaultPrevented 识别，这里不再重复处理。
 */

type MenuTarget =
  | { kind: "terminal"; x: number; y: number; tabId: string }
  | {
    kind: "input";
    x: number;
    y: number;
    element: HTMLInputElement | HTMLTextAreaElement;
  };

/** 只有文本类输入框才需要编辑菜单 */
function isEditableField(
  field: HTMLInputElement | HTMLTextAreaElement,
): boolean {
  if (field.disabled || field.readOnly) return false;
  const nonText = new Set([
    "checkbox",
    "radio",
    "file",
    "color",
    "range",
    "button",
    "submit",
    "reset",
    "image",
  ]);
  return !nonText.has((field as HTMLInputElement).type ?? "text");
}

async function copyText(text: string): Promise<void> {
  if (!text) {
    toast.info("没有可复制的内容");
    return;
  }
  try {
    await navigator.clipboard.writeText(text);
    toast.success("已复制");
  } catch {
    toast.error("复制失败", "当前环境不允许访问剪贴板");
  }
}

/**
 * 受控输入框必须通过 insertText 命令写入，
 * 这样浏览器会派发 input 事件，React 才能同步 state。
 */
function insertIntoField(
  field: HTMLInputElement | HTMLTextAreaElement,
  text: string,
): void {
  field.focus();
  const ok = document.execCommand("insertText", false, text);
  if (!ok) {
    field.setRangeText(
      text,
      field.selectionStart ?? 0,
      field.selectionEnd ?? field.value.length,
      "end",
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
}

export function ContextMenuGuard() {
  const [target, setTarget] = useState<MenuTarget | null>(null);

  useEffect(() => {
    const onContextMenu = (event: MouseEvent) => {
      if (event.defaultPrevented) return;
      // 其余区域一律禁止原生菜单，且不给应用内菜单
      event.preventDefault();
      setTarget(null);

      const el = event.target;
      if (!(el instanceof HTMLElement)) return;

      const terminalHost = el.closest<HTMLElement>(".xl-terminal");
      const tabId = terminalHost?.dataset.tabId;
      if (terminalHost && tabId && terminalHandles.has(tabId)) {
        setTarget({
          kind: "terminal",
          x: event.clientX,
          y: event.clientY,
          tabId,
        });
        return;
      }

      const field = el.closest<HTMLInputElement | HTMLTextAreaElement>(
        "input, textarea",
      );
      if (field && isEditableField(field)) {
        setTarget({
          kind: "input",
          x: event.clientX,
          y: event.clientY,
          element: field,
        });
      }
    };

    document.addEventListener("contextmenu", onContextMenu);
    return () => document.removeEventListener("contextmenu", onContextMenu);
  }, []);

  if (!target) return null;

  let entries: MenuEntry[] = [];

  if (target.kind === "terminal") {
    const handle = terminalHandles.get(target.tabId);
    entries = [
      {
        type: "item",
        id: "copy",
        label: "复制选中内容",
        icon: "copy",
        disabled: !handle,
        onSelect: () => {
          void handle
            ?.copy()
            .then(() => toast.success("已复制终端选中内容"))
            .catch(() => toast.error("复制失败", "未选中内容或剪贴板不可用"));
        },
      },
      {
        type: "item",
        id: "paste",
        label: "粘贴",
        icon: "clippy",
        disabled: !handle,
        onSelect: () => {
          void handle
            ?.paste()
            .catch(() => toast.error("粘贴失败", "当前环境不允许读取剪贴板"));
        },
      },
      { type: "separator", id: "sep" },
      {
        type: "item",
        id: "select-all",
        label: "全选",
        icon: "select-all",
        shortcut: "Ctrl+A",
        disabled: !handle,
        onSelect: () => handle?.selectAll(),
      },
      {
        type: "item",
        id: "clear",
        label: "清屏",
        icon: "clear-all",
        disabled: !handle,
        onSelect: () => handle?.clear(),
      },
    ];
  } else {
    const field = target.element;
    entries = [
      {
        type: "item",
        id: "copy",
        label: "复制",
        icon: "copy",
        onSelect: () => {
          const selected = field.value.slice(
            field.selectionStart ?? 0,
            field.selectionEnd ?? 0,
          );
          void copyText(selected || field.value);
        },
      },
      {
        type: "item",
        id: "paste",
        label: "粘贴",
        icon: "clippy",
        onSelect: () => {
          void navigator.clipboard
            .readText()
            .then((text) => {
              if (text) insertIntoField(field, text);
              else toast.info("剪贴板为空");
            })
            .catch(() => toast.error("粘贴失败", "当前环境不允许读取剪贴板"));
        },
      },
      { type: "separator", id: "sep" },
      {
        type: "item",
        id: "select-all",
        label: "全选",
        icon: "select-all",
        onSelect: () => field.select(),
      },
      {
        type: "item",
        id: "clear",
        label: "清除",
        icon: "close",
        onSelect: () => {
          field.focus();
          field.select();
          insertIntoField(field, "");
        },
      },
    ];
  }

  return (
    <Menu
      x={target.x}
      y={target.y}
      entries={entries}
      ariaLabel={target.kind === "terminal" ? "终端" : "编辑"}
      onClose={() => setTarget(null)}
    />
  );
}
