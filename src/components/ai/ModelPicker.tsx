import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import type { ModelInfo } from "../../types/ai";
import { useChatStore } from "../../stores/chatStore";
import { cn } from "../../utils/cn";
import { SPRING_DEFAULT } from "../../utils/motion";
import { mountFloating } from "../ui/placement";
import { Icon } from "../ui/Icon";
import { ModelConfigDialog } from "./ModelConfigDialog";
import "./ModelPicker.css";

interface DialogState {
  open: boolean;
  model: ModelInfo | null;
}

/**
 * Composer 工具行：模型选择。
 *
 * <p>模型全部来自后端模型配置；未配置任何模型时，展开只显示「添加模型」按钮，
 * 点击后弹出配置模态弹窗。配置完成后新模型会自动设为当前并绑定到智能体。
 */
export function ModelPicker() {
  const listId = useId();
  const models = useChatStore((state) => state.models);
  const modelId = useChatStore((state) => state.modelId);
  const loading = useChatStore((state) => state.loading);
  const setModel = useChatStore((state) => state.setModel);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState>({ open: false, model: null });

  const selected = models.find((model) => model.id === modelId);

  const close = (refocus = true) => {
    setOpen(false);
    if (refocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (
        popupRef.current?.contains(target) ||
        triggerRef.current?.contains(target)
      ) {
        return;
      }
      setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    const popup = popupRef.current;
    if (!popup) return undefined;
    const handle = mountFloating(popup, {
      getAnchorRect: () => {
        const el = triggerRef.current;
        return el && el.isConnected ? el.getBoundingClientRect() : null;
      },
      align: "start",
      gap: 6,
      maxHeight: 320,
      placement: "top",
      onAnchorGone: () => setOpen(false),
    });
    const initial =
      popup.querySelector<HTMLButtonElement>('[aria-checked="true"]') ??
      popup.querySelector<HTMLButtonElement>("button:not(:disabled)");
    if (initial) initial.focus();
    else popup.focus();
    return () => handle.destroy();
  }, [open]);

  const openCreate = () => {
    close();
    setDialog({ open: true, model: null });
  };

  const selectModel = (model: ModelInfo) => {
    close();
    if (model.id !== modelId) void setModel(model.id);
  };

  const handleSaved = async (saved: ModelInfo, creating: boolean) => {
    const store = useChatStore.getState();
    await store.refreshCatalog();
    /* 新建后直接切到刚配置好的模型；编辑当前模型时绑定没变，不需要重复切换 */
    if (creating) await store.setModel(saved.id);
  };

  const onPopupKeyDown = (event: React.KeyboardEvent) => {
    const buttons = Array.from(
      popupRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? [],
    );
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (buttons.length === 0) return;
    event.preventDefault();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next =
      current < 0
        ? 0
        : (current + step + buttons.length) % buttons.length;
    buttons[next]?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label="选择模型"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={cn("xl-select xl-select--compact", open && "is-open")}
        onClick={() => (open ? close() : setOpen(true))}
        onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") && !open) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <Icon name="chip" />
        <span className="xl-select__label xl-ellipsis">
          {loading && models.length === 0
            ? "加载中…"
            : selected?.label ?? "模型"}
        </span>
        <Icon name="chevron-down" className="xl-select__chevron" />
      </button>

      {open &&
        createPortal(
          <motion.div
            ref={popupRef}
            id={listId}
            role="menu"
            aria-label="选择模型"
            tabIndex={-1}
            className="xl-select__popup xl-select__popup--compact xl-modelpicker__popup"
            initial={{ opacity: 0, scale: 0.97, y: 4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={SPRING_DEFAULT}
            style={{ transformOrigin: "bottom left" }}
            onKeyDown={onPopupKeyDown}
          >
            {models.map((model) => {
              const active = model.id === modelId;
              return (
                <button
                  key={model.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  className={cn(
                    "xl-select__option",
                    "xl-modelpicker__option",
                    active && "is-selected",
                  )}
                  onClick={() => selectModel(model)}
                >
                  <span className="xl-select__text">
                    <span className="xl-select__option-label">
                      <span className="xl-select__option-name">{model.label}</span>
                    </span>
                    <span className="xl-select__option-desc">
                      {model.modelName}
                      {model.provider ? ` · ${model.provider}` : ""}
                    </span>
                  </span>
                  {active && <Icon name="check" className="xl-select__check" />}
                </button>
              );
            })}

            {models.length > 0 && (
              <div className="xl-modelpicker__divider" role="separator" />
            )}

            <button
              type="button"
              role="menuitem"
              className="xl-modelpicker__add"
              onClick={openCreate}
            >
              <Icon name="add" />
              <span>添加模型</span>
            </button>
          </motion.div>,
          document.body,
        )}

      {dialog.open && (
        <ModelConfigDialog
          model={dialog.model}
          onClose={() => setDialog({ open: false, model: null })}
          onSaved={(saved) => handleSaved(saved, dialog.model === null)}
        />
      )}
    </>
  );
}
