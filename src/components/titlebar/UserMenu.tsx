import { useCallback, useState } from "react";
import { useAuthStore } from "../../stores/authStore";
import { useUpdateStore } from "../../stores/updateStore";
import { openExternalUrl } from "../../utils/openExternal";
import { Icon } from "../ui/Icon";
import { Popover } from "../ui/Popover";
import { ChangePasswordDialog } from "./ChangePasswordDialog";
import "./UserMenu.css";

const DOCS_URL = "https://term.xiaolin.help/articles";
const CONTACT_URL = "https://term.xiaolin.help/contact";
const ISSUES_URL = "https://term.xiaolin.help/contact";

interface MenuRow {
  id: string;
  label: string;
  icon: string;
  run: () => void;
}

/** 标题栏右上角账号头像按钮：点击弹出账号面板（身份 + 检查更新 / 帮助 / 联系 / 反馈 / 退出） */
export function UserMenu() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const [passwordOpen, setPasswordOpen] = useState(false);

  const close = useCallback(() => setOpen(false), []);

  const displayName = user?.nickname?.trim() || user?.username || "未登录";
  const initial = Array.from(displayName)[0]?.toUpperCase() ?? "U";

  const rows: MenuRow[] = [
    {
      id: "password",
      label: "修改密码",
      icon: "lock",
      run: () => setPasswordOpen(true),
    },
    {
      id: "update",
      label: "检查更新",
      icon: "refresh",
      run: () => {
        void useUpdateStore.getState().check({ manual: true });
      },
    },
    {
      id: "docs",
      label: "帮助文档",
      icon: "files",
      run: () => void openExternalUrl(DOCS_URL),
    },
    {
      id: "contact",
      label: "联系我们",
      icon: "comment-discussion",
      run: () => void openExternalUrl(CONTACT_URL),
    },
    {
      id: "issue",
      label: "报告问题",
      icon: "bug",
      run: () => void openExternalUrl(ISSUES_URL),
    },
  ];

  return (
    <>
      <button
        ref={setAnchor}
        type="button"
        className="xl-avatar-btn"
        aria-label="账号菜单"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={displayName}
        onClick={() => setOpen((value) => !value)}
      >
        <span className="xl-avatar-btn__initial" aria-hidden>
          {initial}
        </span>
      </button>

      <Popover
        anchor={anchor}
        open={open}
        onClose={close}
        align="end"
        gap={6}
        ariaLabel="账号菜单"
        className="xl-user-popover"
      >
        <div className="xl-user-popover__head">
          <span className="xl-user-popover__avatar" aria-hidden>
            {initial}
          </span>
          <span className="xl-user-popover__identity">
            <span className="xl-user-popover__name">{displayName}</span>
            <span className="xl-user-popover__account">用户名：{user?.username ?? "—"}</span>
          </span>
        </div>

        <div className="xl-user-popover__list" role="menu">
          {rows.map((row) => (
            <button
              key={row.id}
              type="button"
              role="menuitem"
              className="xl-user-popover__item"
              onClick={() => {
                close();
                row.run();
              }}
            >
              <span className="xl-user-popover__icon" aria-hidden>
                <Icon name={row.icon} />
              </span>
              <span className="xl-user-popover__label">{row.label}</span>
            </button>
          ))}
        </div>

        <div className="xl-user-popover__divider" role="separator" />

        <button
          type="button"
          role="menuitem"
          className="xl-user-popover__item is-danger"
          onClick={() => {
            close();
            void logout();
          }}
        >
          <span className="xl-user-popover__icon" aria-hidden>
            <Icon name="logout" />
          </span>
          <span className="xl-user-popover__label">退出登录</span>
        </button>
      </Popover>

      {passwordOpen && (
        <ChangePasswordDialog onClose={() => setPasswordOpen(false)} />
      )}
    </>
  );
}
