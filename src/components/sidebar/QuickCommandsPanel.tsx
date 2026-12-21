import { useMemo, useState } from "react";
import { Icon } from "../ui/Icon";

import { Button, Input, Menu, TextArea, type MenuEntry } from "../ui";
import {
  useQuickCommandStore,
  visibleQuickCommands,
} from "../../stores/quickCommandStore";
import { runQuickCommand } from "../../services/terminal/quickCommands";
import { useServerStore } from "../../stores/serverStore";
import { toast } from "../../stores/toastStore";
import { cn } from "../../utils/cn";
import "./QuickCommands.css";

/**
 * 快捷命令面板（electerm quick-commands 的前端子集）：
 * - 点击条目直接发送到活动终端（多行逐行执行）；
 * - 支持 {{time}} {{date}} {{host}} {{clipboard}} {{selection}} 模板变量；
 * - 条目可增删改，按使用频率排序。
 */
export function QuickCommandsPanel() {
  const commands = useQuickCommandStore((state) => state.commands);
  const query = useQuickCommandStore((state) => state.query);
  const setQuery = useQuickCommandStore((state) => state.setQuery);
  const editingId = useQuickCommandStore((state) => state.editingId);
  const draft = useQuickCommandStore((state) => state.draft);
  const startCreate = useQuickCommandStore((state) => state.startCreate);
  const startEdit = useQuickCommandStore((state) => state.startEdit);
  const cancelEdit = useQuickCommandStore((state) => state.cancelEdit);
  const updateDraft = useQuickCommandStore((state) => state.updateDraft);
  const saveDraft = useQuickCommandStore((state) => state.saveDraft);
  const remove = useQuickCommandStore((state) => state.remove);
  const markUsed = useQuickCommandStore((state) => state.markUsed);
  const [menu, setMenu] = useState<{ x: number; y: number; id: string } | null>(
    null,
  );
  const runtimes = useServerStore((state) => state.runtimes);

  const connected = Object.values(runtimes).some(
    (runtime) => runtime.status === "connected",
  );
  const visible = useMemo(
    () => visibleQuickCommands(commands, query),
    [commands, query],
  );

  const run = async (id: string) => {
    const command = commands.find((item) => item.id === id);
    if (!command) return;
    if (!connected) {
      toast.info("先连接一台服务器", "快捷命令需要活动终端");
      return;
    }
    const sent = await runQuickCommand(command);
    if (sent === 0) {
      toast.info("没有可用的终端", "请先打开一个终端标签");
      return;
    }
    markUsed(id);
  };

  const entries: MenuEntry[] = menu
    ? [
      {
        type: "item",
        id: "run",
        label: "运行",
        icon: "play",
        onSelect: () => void run(menu.id),
      },
      {
        type: "item",
        id: "edit",
        label: "编辑",
        icon: "edit",
        onSelect: () => startEdit(menu.id),
      },
      {
        type: "item",
        id: "delete",
        label: "删除",
        icon: "trash",
        danger: true,
        onSelect: () => remove(menu.id),
      },
    ]
    : [];

  return (
    <div className="xl-qc">
      <header className="xl-qc__header">
        <span className="xl-qc__title">快捷命令</span>
        <Button icon="add" variant="ghost" onClick={startCreate}>
          新建
        </Button>
      </header>

      <div className="xl-qc__search">
        <Input
          value={query}
          placeholder="筛选命令、标签"
          icon="search"
          aria-label="筛选快捷命令"
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>

      {draft && (
        <div className="xl-qc__editor">
          <Input
            value={draft.name}
            placeholder="命令名称"
            aria-label="命令名称"
            onChange={(event) => updateDraft({ name: event.target.value })}
          />
          <TextArea
            value={draft.command}
            placeholder={"每行一条命令，例如：\nuname -a\ndf -h"}
            aria-label="命令内容"
            rows={4}
            onChange={(event) => updateDraft({ command: event.target.value })}
          />
          <Input
            value={draft.labels}
            placeholder="标签（空格分隔，可选）"
            aria-label="标签"
            onChange={(event) => updateDraft({ labels: event.target.value })}
          />
          <div className="xl-qc__editor-actions">
            <Button
              variant="primary"
              onClick={() => {
                if (!saveDraft()) {
                  toast.error("保存失败", "名称与命令内容不能为空");
                }
              }}
            >
              保存
            </Button>
            <Button variant="ghost" onClick={cancelEdit}>
              取消
            </Button>
          </div>
        </div>
      )}

      <div className="xl-qc__list" role="list">
        {visible.length === 0 && (
          <p className="xl-qc__empty">没有匹配的命令</p>
        )}
        {visible.map((command) => (
          <div
            key={command.id}
            role="listitem"
            className={cn("xl-qc__item", editingId === command.id && "is-editing")}
            onClick={() => void run(command.id)}
            onContextMenu={(event) => {
              event.preventDefault();
              setMenu({ x: event.clientX, y: event.clientY, id: command.id });
            }}
            title="点击发送到活动终端"
          >
            <div className="xl-qc__item-main">
              <span className="xl-qc__name">{command.name}</span>
              <code className="xl-qc__command">{command.command.replace(/\n/g, " ; ")}</code>
            </div>
            <div className="xl-qc__item-meta">
              {command.labels.map((label) => (
                <span key={label} className="xl-qc__label">
                  {label}
                </span>
              ))}
              {command.clickCount > 0 && (
                <span className="xl-qc__count">{command.clickCount}×</span>
              )}
            </div>
            <button
              type="button"
              className="xl-qc__play"
              data-no-drag
              aria-label={`运行 ${command.name}`}
              onClick={(event) => {
                event.stopPropagation();
                void run(command.id);
              }}
            >
              <Icon name="play" aria-hidden />
            </button>
          </div>
        ))}
      </div>

      <p className="xl-qc__hint">
        支持模板变量 <code>{"{{time}}"}</code> <code>{"{{date}}"}</code>{" "}
        <code>{"{{host}}"}</code> <code>{"{{clipboard}}"}</code>
      </p>

      {menu && (
        <Menu
          x={menu.x}
          y={menu.y}
          entries={entries}
          ariaLabel="快捷命令操作"
          onClose={() => setMenu(null)}
        />
      )}
    </div>
  );
}
