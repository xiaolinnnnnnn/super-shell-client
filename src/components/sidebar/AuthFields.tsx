import type { AuthType, ServerDraft, ServerDraftErrors } from "../../types/server";
import { Input, Select } from "../ui";
import type { SelectOption } from "../ui";

const AUTH_OPTIONS: SelectOption[] = [
  {
    value: "password",
    label: "密码",
    description: "使用账号密码登录",
    icon: "key",
  },
  {
    value: "privateKey",
    label: "私钥",
    description: "使用本地私钥文件登录",
    icon: "file-key",
  },
];

interface AuthFieldsProps {
  draft: ServerDraft;
  errors: ServerDraftErrors;
  onChange: (patch: Partial<ServerDraft>) => void;
}

export function AuthFields({ draft, errors, onChange }: AuthFieldsProps) {
  return (
    <>
      <div className="xl-field">
        <label className="xl-field__label" htmlFor="server-auth">
          认证方式
        </label>
        <Select
          value={draft.authType}
          options={AUTH_OPTIONS}
          ariaLabel="认证方式"
          onChange={(value) => onChange({ authType: value as AuthType })}
          className="xl-field__control"
        />
      </div>

      {draft.authType === "password" ? (
        <div className="xl-field">
          <label className="xl-field__label" htmlFor="server-password">
            密码 <span className="xl-field__required">*</span>
          </label>
          <Input
            id="server-password"
            type="password"
            value={draft.password}
            placeholder="登录密码"
            autoComplete="new-password"
            invalid={Boolean(errors.password)}
            onChange={(event) => onChange({ password: event.target.value })}
          />
          {errors.password && (
            <p className="xl-field__error">{errors.password}</p>
          )}
          <p className="xl-field__hint">
            一期为演示数据；真实凭据将由 Java 服务加密保存，不下发前端。
          </p>
        </div>
      ) : (
        <>
          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-key">
              私钥路径 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="server-key"
              value={draft.privateKeyPath}
              mono
              placeholder="~/.ssh/id_ed25519"
              invalid={Boolean(errors.privateKeyPath)}
              onChange={(event) =>
                onChange({ privateKeyPath: event.target.value })
              }
            />
            {errors.privateKeyPath && (
              <p className="xl-field__error">{errors.privateKeyPath}</p>
            )}
          </div>
          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-passphrase">
              Passphrase
            </label>
            <Input
              id="server-passphrase"
              type="password"
              value={draft.passphrase}
              placeholder="私钥口令（可留空）"
              onChange={(event) => onChange({ passphrase: event.target.value })}
            />
          </div>
        </>
      )}
    </>
  );
}
