import { create } from "zustand";
import { persist } from "zustand/middleware";
import { dualPersistStorage } from "../utils/dualCache";
import {
  QUICK_COMMAND_SEEDS,
  type QuickCommand,
} from "../types/quickCommand";

interface QuickCommandState {
  commands: QuickCommand[];
  query: string;
  /** 正在编辑的命令（null 表示列表态） */
  editingId: string | null;
  draft: { name: string; command: string; labels: string } | null;

  setQuery: (query: string) => void;
  startCreate: () => void;
  startEdit: (id: string) => void;
  cancelEdit: () => void;
  updateDraft: (patch: Partial<NonNullable<QuickCommandState["draft"]>>) => void;
  saveDraft: () => boolean;
  remove: (id: string) => void;
  markUsed: (id: string) => void;
  resetToSeeds: () => void;
}

const emptyDraft = () => ({ name: "", command: "", labels: "" });

const toLabels = (raw: string): string[] =>
  raw
    .split(/[,，\s]+/)
    .map((label) => label.trim())
    .filter(Boolean);

export const useQuickCommandStore = create<QuickCommandState>()(
  persist(
    (set, get) => ({
      commands: QUICK_COMMAND_SEEDS,
      query: "",
      editingId: null,
      draft: null,

      setQuery: (query) => set({ query }),

      startCreate: () => set({ editingId: "", draft: emptyDraft() }),

      startEdit: (id) => {
        const command = get().commands.find((item) => item.id === id);
        if (!command) return;
        set({
          editingId: id,
          draft: {
            name: command.name,
            command: command.command,
            labels: command.labels.join(" "),
          },
        });
      },

      cancelEdit: () => set({ editingId: null, draft: null }),

      updateDraft: (patch) =>
        set({ draft: { ...(get().draft ?? emptyDraft()), ...patch } }),

      saveDraft: () => {
        const draft = get().draft;
        if (!draft) return false;
        const name = draft.name.trim();
        const command = draft.command.trim();
        if (!name || !command) return false;

        const editingId = get().editingId;
        const labels = toLabels(draft.labels);

        if (editingId) {
          set({
            commands: get().commands.map((item) =>
              item.id === editingId ? { ...item, name, command, labels } : item,
            ),
            editingId: null,
            draft: null,
          });
          return true;
        }

        const created: QuickCommand = {
          id: `qc-${crypto.randomUUID()}`,
          name,
          command,
          labels,
          clickCount: 0,
        };
        set({
          commands: [...get().commands, created],
          editingId: null,
          draft: null,
        });
        return true;
      },

      remove: (id) =>
        set({ commands: get().commands.filter((item) => item.id !== id) }),

      markUsed: (id) =>
        set({
          commands: get().commands.map((item) =>
            item.id === id ? { ...item, clickCount: item.clickCount + 1 } : item,
          ),
        }),

      resetToSeeds: () => set({ commands: QUICK_COMMAND_SEEDS, query: "" }),
    }),
    {
      name: "xl.quick-commands.v1",
      storage: dualPersistStorage as never,
      version: 1,
      partialize: (state) => ({ commands: state.commands }),
    },
  ),
);

/** 列表展示顺序：搜索命中优先，其次按使用频率、名称 */
export function visibleQuickCommands(
  commands: QuickCommand[],
  query: string,
): QuickCommand[] {
  const keyword = query.trim().toLowerCase();
  const matched = keyword
    ? commands.filter(
      (item) =>
        item.name.toLowerCase().includes(keyword) ||
        item.command.toLowerCase().includes(keyword) ||
        item.labels.some((label) => label.toLowerCase().includes(keyword)),
    )
    : commands;
  return [...matched].sort(
    (a, b) => b.clickCount - a.clickCount || a.name.localeCompare(b.name, "zh"),
  );
}
