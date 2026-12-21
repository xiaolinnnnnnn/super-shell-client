import { useRef, useState } from "react";
import type { AuthType, ServerDraft, ServerDraftErrors } from "../../types/server";
import { IconButton, Input, Select } from "../ui";
import type { SelectOption } from "../ui";
import "./AuthFields.css";

/**
 * 「私钥」选项图标。
 *
 * <p>codicon 没有 file-key 这个字形（`codicon-file-key` 渲染为空白），
 * 于是这一项看起来比「密码」少一个图标。这里直接画一个「文件 + 钥匙孔」的 SVG，
 * 尺寸/颜色与 codicon 对齐，两项视觉重量一致。
 */
function PrivateKeyIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.2"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
    >
      <path d="M9.5 1.75H4.25a1 1 0 0 0-1 1v10.5a1 1 0 0 0 1 1h7.5a1 1 0 0 0 1-1V5z" />
      <path d="M9.5 1.75V5h3.25" />
      <circle cx="8" cy="8.75" r="1.6" />
      <path d="M8 10.35v1.6" />
    </svg>
  );
}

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
    icon: <PrivateKeyIcon />,
  },
];

interface AuthFieldsProps {
  draft: ServerDraft;
  errors: ServerDraftErrors;
  onChange: (patch: Partial<ServerDraft>) => void;
}

export function AuthFields({ draft, errors, onChange }: AuthFieldsProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);

  /**
   * 读取上传的私钥文件。
   *
   * <p>浏览器拿不到用户选择的绝对路径（安全限制），只能读内容；
   * 所以这里把内容放进 `privateKeyContent` 一起提交，服务端会把它加密落库。
   */
  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const content = await file.text();
      if (!/PRIVATE KEY|PuTTY-User-Key-File/.test(content)) {
        setUploadError("该文件不是有效的 SSH 私钥，请重新选择");
        return;
      }
      setUploadError(null);
      /*
       * 只提交内容，不伪造路径：
       * 浏览器拿不到用户选择的绝对路径，如果把文件名塞进路径框，
       * 保存后编辑时会拿这个名字去读文件，必然报「私钥文件不存在」。
       */
      onChange({ privateKeyContent: content, privateKeyFileName: file.name });
    } catch {
      setUploadError("读取文件失败，请重试或直接粘贴私钥内容");
    }
  };

  const uploaded = Boolean(draft.privateKeyContent);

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
            placeholder={draft.hasStoredPassword ? "已保存，留空表示不修改" : "登录密码"}
            autoComplete="new-password"
            invalid={Boolean(errors.password)}
            onChange={(event) => onChange({ password: event.target.value })}
          />
          {errors.password && (
            <p className="xl-field__error">{errors.password}</p>
          )}
          <p className="xl-field__hint">
            凭据会加密保存，不会在此处回显。
          </p>
        </div>
      ) : (
        <>
          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-key">
              私钥 <span className="xl-field__required">*</span>
            </label>
            <Input
              id="server-key"
              value={draft.privateKeyPath}
              mono
              placeholder="~/.ssh/id_ed25519"
              invalid={Boolean(errors.privateKeyPath)}
              onChange={(event) => {
                const value = event.target.value;
                setUploadError(null);
                /* 手动改路径时丢弃已读取的内容，避免「路径与内容不一致」 */
                onChange({ privateKeyPath: value, privateKeyContent: "", privateKeyFileName: "" });
              }}
              suffix={
                <span className="xl-auth__suffix">
                  {uploaded && (
                    <IconButton
                      icon="close"
                      label="清除已读取的私钥"
                      size={16}
                      onClick={() => {
                        setUploadError(null);
                        onChange({ privateKeyContent: "", privateKeyFileName: "" });
                      }}
                    />
                  )}
                  <IconButton
                    icon={uploaded ? "pass-filled" : "cloud-upload"}
                    label={uploaded ? "私钥已读取，点击重新选择" : "上传私钥文件"}
                    size={16}
                    active={uploaded}
                    onClick={() => fileRef.current?.click()}
                  />
                </span>
              }
            />
            <input
              ref={fileRef}
              type="file"
              className="xl-auth__file"
              accept="*/*"
              onChange={(event) => {
                void handleFile(event.target.files?.[0]);
                /* 允许重复选择同一个文件 */
                event.target.value = "";
              }}
            />
            {errors.privateKeyPath && (
              <p className="xl-field__error">{errors.privateKeyPath}</p>
            )}
            {uploadError && <p className="xl-field__error">{uploadError}</p>}
            <p className="xl-field__hint">
              {uploaded
                ? `已读取 ${draft.privateKeyFileName || "私钥文件"}，保存后加密存储。`
                : draft.hasStoredKey
                  ? "已保存私钥，留空表示沿用；填写路径或上传文件可替换。"
                  : "填写私钥文件绝对路径，或点右侧按钮上传（支持常见 SSH 私钥格式）。"}
            </p>
          </div>
          <div className="xl-field">
            <label className="xl-field__label" htmlFor="server-passphrase">
              口令
            </label>
            <Input
              id="server-passphrase"
              type="password"
              value={draft.passphrase}
              placeholder="私钥口令（未加密的私钥留空）"
              autoComplete="new-password"
              onChange={(event) => onChange({ passphrase: event.target.value })}
            />
            <p className="xl-field__hint">
              私钥生成时设置的口令；没有口令就留空。
            </p>
          </div>
        </>
      )}
    </>
  );
}
