import { useEffect, useState } from "react";
import { toast } from "../../stores/toastStore";
import { Menu, type MenuEntry } from "./Menu";
import { SelectAllIcon } from "./icons";

/**
 * 全局右键策略（§4.9）：阻断浏览器 / WebView2 的原生上下文菜单，
 * 只在「终端区域」与「输入区」提供应用内自建菜单，其余区域右键无菜单。
 *
 * 监听挂在 document 冒泡阶段：React 19 把事件绑定在 root 容器上，
 * 因此组件内已 preventDefault 的右键（服务器行、标签页等应用内菜单）
 * 会先执行并被 defaultPrevented 识别，这里不再重复处理。
 */

/**
 * 终端右键菜单由 services/terminal/XtermEngine 独占（它需要拿到 xterm 上的
 * 选区状态与查找 / 分屏等能力），这里只处理输入框，避免两套菜单抢同一个事件。
 */
type MenuTarget = {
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
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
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

  const field = target.element;
  const entries: MenuEntry[] = [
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
          })
          .catch(() => toast.error("粘贴失败", "当前环境不允许读取剪贴板"));
      },
    },
    { type: "separator", id: "sep" },
    {
      type: "item",
      id: "select-all",
      label: "全选",
      /* 与终端内容区右键菜单共用同一个自绘图标，两处观感一致 */
      icon: <SelectAllIcon />,
      onSelect: () => field.select(),
    },
  ];

  return (
    <Menu
      x={target.x}
      y={target.y}
      entries={entries}
      ariaLabel="编辑"
      onClose={() => setTarget(null)}
    />
  );
}
