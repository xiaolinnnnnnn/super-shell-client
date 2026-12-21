import { Icon } from "../ui/Icon";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import { SPRING_SOFT } from "../../utils/motion";
import { useApprovalStore } from "../../stores/approvalStore";
import { useChatStore } from "../../stores/chatStore";
import { toast } from "../../stores/toastStore";
import { useUiStore, type ThemeName } from "../../stores/uiStore";
import { cn } from "../../utils/cn";
import { Button, IconButton } from "../ui";
import { AboutSection } from "./sections/About";
import { ChangelogSection } from "./sections/Changelog";
import { AiSection } from "./sections/Ai";
import { AppearanceSection } from "./sections/Appearance";
import { GeneralSection } from "./sections/General";
import { PermissionsSection } from "./sections/Permissions";
import { TerminalSection } from "./sections/Terminal";
import type { SectionProps, SettingsDraft, SettingsSection } from "./types";
import "./SettingsDialog.css";

interface NavItem {
  id: SettingsSection;
  label: string;
  icon: string;
  render: (props: SectionProps) => ReactNode;
}

const NAV: NavItem[] = [
  { id: "general", label: "通用", icon: "settings-gear", render: (p) => <GeneralSection {...p} /> },
  { id: "appearance", label: "外观", icon: "symbol-color", render: (p) => <AppearanceSection {...p} /> },
  { id: "terminal", label: "终端", icon: "terminal", render: (p) => <TerminalSection {...p} /> },
  { id: "ai", label: "AI 助手", icon: "sparkle", render: (p) => <AiSection {...p} /> },
  { id: "permissions", label: "权限规则", icon: "shield", render: (p) => <PermissionsSection {...p} /> },
  { id: "changelog", label: "更新日志", icon: "history", render: () => <ChangelogSection /> },
  { id: "about", label: "关于", icon: "info", render: () => <AboutSection /> },
];

function readDraft(): SettingsDraft {
  const ui = useUiStore.getState();
  const chat = useChatStore.getState();
  const approval = useApprovalStore.getState();
  return {
    theme: ui.theme,
    settings: { ...ui.settings },
    modelId: chat.modelId,
    agentId: chat.agentId,
    permissionMode: approval.mode,
    rules: approval.rules.map((rule) => ({ ...rule })),
  };
}

const FOCUSABLE =
  'button:not(:disabled), input:not(:disabled), textarea:not(:disabled), [role="combobox"]:not(:disabled)';

/**
 * 设置对话框（§9.12）：420→720px，左侧 6 分区 + 右侧内容，
 * 主题改动即时预览，取消则回滚到打开前的主题。
 */
export function SettingsDialog() {
  const overlay = useUiStore((state) => state.overlay);
  const closeOverlay = useUiStore((state) => state.closeOverlay);
  const open = overlay === "settings";

  const [section, setSection] = useState<SettingsSection>("general");
  const [draft, setDraft] = useState<SettingsDraft>(readDraft);
  const dialogRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const originalTheme = useRef<ThemeName>("dark-modern");
  const committed = useRef(false);

  // 每次打开重置草稿并记录原始主题；未应用就关闭时回滚主题
  useEffect(() => {
    if (!open) return;
    originalTheme.current = useUiStore.getState().theme;
    committed.current = false;
    // 记录触发元素，关闭后归还焦点
    triggerRef.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    setDraft(readDraft());
    setSection("general");
    // AI 分区需要模型 / 智能体目录，面板折叠时可能尚未初始化
    void useChatStore.getState().init().then(() => {
      /* 目录加载完再回填一次：agentId 是「按当前目录解析出来的值」，不是固定默认值 */
      const chat = useChatStore.getState();
      setDraft((prev) => ({ ...prev, modelId: chat.modelId, agentId: chat.agentId }));
    });
    dialogRef.current?.focus();
    const frame = requestAnimationFrame(() => {
      if (document.activeElement === document.body) dialogRef.current?.focus();
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        closeOverlay();
        return;
      }
      if (event.key !== "Tab" || !dialogRef.current) return;
      const nodes = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE),
      );
      if (nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKeyDown);
      if (!committed.current) {
        useUiStore.getState().setTheme(originalTheme.current);
      }
      if (triggerRef.current && document.contains(triggerRef.current)) {
        triggerRef.current.focus();
      }
    };
  }, [open, closeOverlay]);

  if (!open) return null;

  const update = (patch: Partial<SettingsDraft>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    if (patch.theme) useUiStore.getState().setTheme(patch.theme);
  };

  const updateSettings = (patch: Partial<SettingsDraft["settings"]>) =>
    setDraft((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));

  const apply = () => {
    const rules = draft.rules
      .map((rule) => ({ ...rule, pattern: rule.pattern.trim() }))
      .filter((rule) => rule.pattern);
    const ui = useUiStore.getState();
    ui.setTheme(draft.theme);
    ui.updateSettings(draft.settings);
    const chat = useChatStore.getState();
    /* 模型选择在 AI 分区已即时绑定；这里只处理草稿里尚未落地的情况 */
    if (draft.modelId && draft.modelId !== chat.modelId) {
      void chat.setModel(draft.modelId);
    }
    /*
     * 智能体不能直接写 draft.agentId：切换 mock / http 后目录会整体变化，
     * 旧 id（mock 预设的 ops 等）后端并不认识，必须按新目录重新解析一次。
     */
    void chat.refreshCatalog(draft.agentId);
    useApprovalStore.getState().setMode(draft.permissionMode);
    useApprovalStore.getState().setRules(rules);
    committed.current = true;
    closeOverlay();
    toast.success("设置已保存");
  };

  const current = NAV.find((item) => item.id === section) ?? NAV[0];

  /* 只有关闭/取消按钮（或 Esc）能关：点遮罩空区域不再关闭对话框 */
  return (
    <div className="xl-backdrop xl-settings-backdrop">
      <motion.div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="xl-settings-title"
        tabIndex={-1}
        className="xl-settings"
        initial={{ opacity: 0, y: 12, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={SPRING_SOFT}
      >
        <header className="xl-settings__header">
          <div className="xl-settings__heading">
            <h2 id="xl-settings-title" className="xl-settings__title">
              设置
            </h2>
            <span className="xl-settings__subtitle">
              {draft.settings.apiMode === "http"
                ? "正式服务 · 更改需点击应用"
                : "演示模式 · 更改需点击应用"}
            </span>
          </div>
          <IconButton icon="close" label="关闭设置" onClick={closeOverlay} />
        </header>

        <div className="xl-settings__body">
          <nav className="xl-settings__nav" aria-label="设置分区" role="tablist">
            {NAV.map((item) => {
              const active = item.id === section;
              return (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  id={`xl-settings-tab-${item.id}`}
                  aria-selected={active}
                  aria-controls="xl-settings-panel"
                  tabIndex={active ? 0 : -1}
                  className={cn("xl-settings__nav-item", active && "is-active")}
                  onClick={() => setSection(item.id)}
                  onKeyDown={(event) => {
                    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
                      return;
                    }
                    event.preventDefault();
                    const index = NAV.findIndex((nav) => nav.id === section);
                    const step = event.key === "ArrowDown" ? 1 : -1;
                    const next = NAV[(index + step + NAV.length) % NAV.length];
                    setSection(next.id);
                    document
                      .getElementById(`xl-settings-tab-${next.id}`)
                      ?.focus();
                  }}
                >
                  <Icon name={item.icon} />
                  <span className="xl-ellipsis">{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div
            id="xl-settings-panel"
            role="tabpanel"
            aria-labelledby={`xl-settings-tab-${section}`}
            className="xl-settings__content"
          >
            {current.render({ draft, update, updateSettings })}
          </div>
        </div>

        <footer className="xl-settings__footer">
          <span className="xl-settings__hint">
            <kbd className="xl-kbd">Esc</kbd> 取消 ·{" "}
            <kbd className="xl-kbd">Ctrl</kbd>+<kbd className="xl-kbd">,</kbd>{" "}
            打开
          </span>
          <Button onClick={closeOverlay}>取消</Button>
          <Button variant="primary" onClick={apply}>
            应用
          </Button>
        </footer>
      </motion.div>
    </div>
  );
}
