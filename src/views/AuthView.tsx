import { lazy, Suspense, useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AsciiField, FluidWordmark, Icon } from "../components/ui";
import logo from "../assets/logo.png";
import { AcidFluid } from "../components/ui/AcidFluid";
import { TitleBar } from "../components/titlebar/TitleBar";
import { HttpError } from "../services/api/http/client";
import { useAuthStore } from "../stores/authStore";
import { useUiStore } from "../stores/uiStore";
import { prefersReducedMotion } from "../utils/motion";
import { cn } from "../utils/cn";
import "./AuthView.css";

/* 棱镜晶体包含 three / R3F，按需异步加载，不阻塞登录页首帧 */
const PrismCrystal = lazy(() =>
  import("../components/ui/PrismCrystal").then((module) => ({ default: module.PrismCrystal })),
);

type Phase = "menu" | "login" | "register" | "bind";
type LoginStep = "username" | "password";

const BRAND_LOGO = { src: logo, size: 44 };

const USERNAME_PATTERN = /^[A-Za-z0-9_.-]+$/;

/* 字符流体背景配色：深色主题沿用参考蓝紫，浅色主题压暗以保证可读 */
const ASCII_FIELD_DARK: [string, string, string] = ["#2942ff", "#8c5cff", "#dbd1ff"];
const ASCII_FIELD_LIGHT: [string, string, string] = ["#9db0ff", "#5f6dff", "#2f45d8"];

function validateUsername(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "请输入用户名";
  if (trimmed.length < 3 || trimmed.length > 16) return "用户名需要 3~16 个字符";
  if (!USERNAME_PATTERN.test(trimmed)) return "只能使用字母、数字、下划线、点和短横线";
  return "";
}

function validateNickname(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "请输入昵称";
  if (trimmed.length > 32) return "昵称最多 32 个字符";
  return "";
}

function validatePassword(value: string): string {
  if (!value) return "请输入密码";
  if (value.length < 6 || value.length > 18) return "密码需要 6~18 位";
  if (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return "密码必须同时包含字母和数字";
  return "";
}

export function AuthView() {
  const login = useAuthStore((state) => state.login);
  const register = useAuthStore((state) => state.register);
  const bindAccount = useAuthStore((state) => state.bindAccount);
  const theme = useUiStore((state) => state.theme);
  const fieldColors = theme === "light-modern" ? ASCII_FIELD_LIGHT : ASCII_FIELD_DARK;

  const reduced = prefersReducedMotion();

  const [phase, setPhase] = useState<Phase>("menu");
  const [menuIndex, setMenuIndex] = useState(0);
  const lastChoiceRef = useRef(0);
  const returnFocusRef = useRef(-1);
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [username, setUsername] = useState("");
  const [nickname, setNickname] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [websitePassword, setWebsitePassword] = useState("");

  const [loginStep, setLoginStep] = useState<LoginStep>("username");
  const [loginReachedPassword, setLoginReachedPassword] = useState(false);
  const [regStep, setRegStep] = useState(0);
  const [regReached, setRegReached] = useState(0);

  const [showPassword, setShowPassword] = useState(false);
  const [fieldError, setFieldError] = useState("");
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const loginUserRef = useRef<HTMLInputElement>(null);
  const loginPassRef = useRef<HTMLInputElement>(null);
  const websiteRef = useRef<HTMLInputElement>(null);
  const regUserRef = useRef<HTMLInputElement>(null);
  const regNickRef = useRef<HTMLInputElement>(null);
  const regPassRef = useRef<HTMLInputElement>(null);
  const regConfirmRef = useRef<HTMLInputElement>(null);

  const clearMessages = () => {
    setFieldError("");
    setFormError("");
  };

  const startLogin = useCallback(() => {
    clearMessages();
    lastChoiceRef.current = 0;
    setMenuIndex(0);
    setLoginStep("username");
    setLoginReachedPassword(false);
    setPhase("login");
  }, []);

  const startRegister = useCallback(() => {
    clearMessages();
    lastChoiceRef.current = 1;
    setMenuIndex(1);
    setNickname("");
    setPassword("");
    setConfirm("");
    setRegStep(0);
    setRegReached(0);
    setPhase("register");
  }, []);

  const backToMenu = useCallback(() => {
    if (submitting) return;
    clearMessages();
    const choice = lastChoiceRef.current;
    setMenuIndex(choice);
    returnFocusRef.current = choice;
    setPhase("menu");
  }, [submitting]);

  const menuItems = [
    { id: "login", title: "登录已有账号", hint: "继续使用你的账号", run: startLogin },
    { id: "register", title: "注册新账号", hint: "第一次使用 SuperShell", run: startRegister },
  ];

  /* 菜单键盘操作：↑↓ 选择，Enter 确认，也可以直接按 1 / 2 */
  useEffect(() => {
    if (phase !== "menu") return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setMenuIndex((index) => (index + 1) % menuItems.length);
      } else if (event.key === "ArrowUp") {
        event.preventDefault();
        setMenuIndex((index) => (index - 1 + menuItems.length) % menuItems.length);
      } else if (event.key === "Enter") {
        event.preventDefault();
        menuItems[menuIndex]?.run();
      } else if (event.key === "1") {
        menuItems[0].run();
      } else if (event.key === "2") {
        menuItems[1].run();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase, menuIndex]);

  /* Esc 返回菜单（提交中不响应） */
  useEffect(() => {
    if (phase === "menu") return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        backToMenu();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [phase, backToMenu]);

  /* 切换步骤时恢复密码隐藏 */
  useEffect(() => {
    setShowPassword(false);
  }, [phase, loginStep, regStep]);

  /* 当前步骤自动聚焦到输入框 */
  useEffect(() => {
    if (phase === "menu" || submitting) return;
    let target: HTMLInputElement | null = null;
    if (phase === "login") {
      target = loginStep === "username" ? loginUserRef.current : loginPassRef.current;
    } else if (phase === "bind") {
      target = websiteRef.current;
    } else if (phase === "register") {
      target = [regUserRef, regNickRef, regPassRef, regConfirmRef][regStep]?.current ?? null;
    }
    if (target) {
      target.focus();
      const end = target.value.length;
      try {
        target.setSelectionRange(end, end);
      } catch {
        /* 忽略不支持的类型 */
      }
    }
  }, [phase, loginStep, regStep, submitting]);

  /* ---------- 登录 ---------- */

  const submitLogin = async () => {
    if (!password) {
      setFieldError("请输入密码");
      return;
    }
    clearMessages();
    setSubmitting(true);
    try {
      await login({ username: username.trim(), password });
    } catch (error) {
      if (error instanceof HttpError && error.code === "E0410") {
        setPhase("bind");
        setWebsitePassword("");
        setFieldError("");
        setSubmitting(false);
        return;
      }
      setFormError(error instanceof Error && error.message ? error.message : "登录失败，请稍后重试");
      setPassword("");
      setLoginStep("password");
      setSubmitting(false);
    }
  };

  const advanceLogin = () => {
    clearMessages();
    if (loginStep === "username") {
      if (!username.trim()) {
        setFieldError("请输入用户名");
        return;
      }
      setLoginStep("password");
      setLoginReachedPassword(true);
      return;
    }
    void submitLogin();
  };

  const submitBind = async () => {
    if (!websitePassword) {
      setFieldError("请输入官网密码");
      return;
    }
    clearMessages();
    setSubmitting(true);
    try {
      await bindAccount({ username: username.trim(), localPassword: password, websitePassword });
    } catch (error) {
      setFormError(error instanceof Error && error.message ? error.message : "绑定失败，请稍后重试");
      setSubmitting(false);
    }
  };

  /* ---------- 注册 ---------- */

  const submitRegister = async () => {
    setSubmitting(true);
    try {
      await register({ username: username.trim(), password, nickname: nickname.trim() });
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : "注册失败，请稍后重试";
      if (error instanceof HttpError && error.code === "E0405") {
        setRegStep(0);
        setFieldError(message);
      } else {
        setFormError(message);
      }
      setSubmitting(false);
    }
  };

  const goRegStep = (next: number) => {
    setRegStep(next);
    setRegReached((reached) => Math.max(reached, next));
  };

  const advanceRegister = () => {
    clearMessages();
    if (regStep === 0) {
      const message = validateUsername(username);
      if (message) {
        setFieldError(message);
        return;
      }
      goRegStep(1);
      return;
    }
    if (regStep === 1) {
      const message = validateNickname(nickname);
      if (message) {
        setFieldError(message);
        return;
      }
      goRegStep(2);
      return;
    }
    if (regStep === 2) {
      const message = validatePassword(password);
      if (message) {
        setFieldError(message);
        return;
      }
      goRegStep(3);
      return;
    }
    if (!confirm) {
      setFieldError("请再次输入密码");
      return;
    }
    if (confirm !== password) {
      setFieldError("两次输入的密码不一致");
      return;
    }
    void submitRegister();
  };

  /* 上下键在输入步骤间切换（用户名/昵称/密码/确认密码） */
  const moveLogin = (dir: -1 | 1) => {
    clearMessages();
    if (dir < 0) {
      if (loginStep === "password") setLoginStep("username");
      return;
    }
    if (loginStep === "username") {
      if (loginReachedPassword) setLoginStep("password");
      else advanceLogin();
    }
  };

  const moveRegister = (dir: -1 | 1) => {
    clearMessages();
    if (dir < 0) {
      if (regStep > 0) setRegStep(regStep - 1);
      return;
    }
    if (regStep >= 3) return;
    if (regStep < regReached) setRegStep(regStep + 1);
    else advanceRegister();
  };

  const arrowActionRef = useRef<((dir: -1 | 1) => void) | null>(null);
  arrowActionRef.current = submitting
    ? null
    : phase === "login"
      ? moveLogin
      : phase === "register"
        ? moveRegister
        : null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      const action = arrowActionRef.current;
      if (!action) return;
      event.preventDefault();
      action(event.key === "ArrowDown" ? 1 : -1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* 有明确下一步时：焦点不在输入框/按钮上也响应 Enter 继续（多选菜单不在此处理） */
  const enterActionRef = useRef<(() => void) | null>(null);
  enterActionRef.current =
    phase === "menu" || submitting
      ? null
      : phase === "login"
        ? advanceLogin
        : phase === "register"
          ? advanceRegister
          : () => void submitBind();

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Enter" || event.defaultPrevented || event.isComposing || event.keyCode === 229) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, button, a, [role=\"option\"]")) return;
      const action = enterActionRef.current;
      if (!action) return;
      event.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  /* ---------- 渲染辅助 ---------- */

  const handleFormSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (submitting) return;
    if (phase === "login") advanceLogin();
    else if (phase === "register") advanceRegister();
    else if (phase === "bind") void submitBind();
  };

  const echoRow = (label: string, value: string, onEdit: () => void, secret = false) => (
    <button type="button" className="xa-echo" onClick={onEdit} disabled={submitting} title="点击修改">
      <span className="xa-field__sigil" aria-hidden>
        ›
      </span>
      <span className="xa-echo__label">{label}</span>
      <span className="xa-echo__value">{secret ? "••••••••" : value}</span>
    </button>
  );

  const itemClass = (active: boolean) => cn("xa-item", active ? "xa-item--active" : "xa-item--past");

  const inputRow = (opts: {
    id: string;
    ref: RefObject<HTMLInputElement | null>;
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    type?: string;
    autoComplete?: string;
    onContinue: () => void;
    /** 当前输入行的错误提示：紧贴横线展示，不使用外框/底色 */
    error?: string;
    extra?: ReactNode;
  }) => (
    <div className="xa-field">
      <label className="xa-field__label" htmlFor={opts.id}>
        {opts.label}
      </label>
      <div className={cn("xa-field__row", opts.error && "is-invalid")}>
        <span className="xa-field__sigil" aria-hidden>
          ›
        </span>
        <input
          id={opts.id}
          ref={opts.ref}
          className="xa-field__input"
          type={opts.type === "password" && showPassword ? "text" : opts.type ?? "text"}
          value={opts.value}
          onChange={(event) => {
            opts.onChange(event.target.value);
            if (fieldError || formError) clearMessages();
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              opts.onContinue();
            }
          }}
          placeholder={opts.placeholder}
          autoComplete={opts.autoComplete}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          disabled={submitting}
        />
        {opts.type === "password" && (
          <button
            type="button"
            className="xa-eye"
            aria-label={showPassword ? "隐藏密码" : "显示密码"}
            aria-pressed={showPassword}
            title={showPassword ? "隐藏密码" : "显示密码"}
            onClick={() => setShowPassword((visible) => !visible)}
            disabled={submitting}
            tabIndex={-1}
          >
            <Icon name={showPassword ? "eye-off" : "eye"} />
          </button>
        )}
      </div>
      {opts.error && (
        <p className="xa-field__error" role="alert">
          {opts.error}
        </p>
      )}
      {opts.extra}
    </div>
  );

  const passwordRules = [
    { ok: password.length >= 6 && password.length <= 18, label: "6~18 位" },
    { ok: /[A-Za-z]/.test(password), label: "包含字母" },
    { ok: /[0-9]/.test(password), label: "包含数字" },
  ];

  const rulesLine = (
    <div className="xa-rules" aria-live="polite">
      {passwordRules.map((rule) => (
        <span key={rule.label} className={cn("xa-rule", rule.ok && "is-ok")}>
          {rule.label}
        </span>
      ))}
    </div>
  );

  const stageKey = phase === "bind" ? "login" : phase;
  const passwordVisible = loginReachedPassword || phase === "bind";

  return (
    <div className="xl-auth">
      <TitleBar variant="minimal" />

      <div className="xl-auth__body">
        <div className="xa-field-layer" aria-hidden="true">
          <AcidFluid light={theme === "light-modern"} />
          <AsciiField colors={fieldColors} cell={10} wander sweep maskSelector=".xl-auth [data-ascii-mask]" />
          <Suspense fallback={null}>
            <PrismCrystal />
          </Suspense>
        </div>

        <main className="xl-auth__main">
          <div className="xa-shell">
          <header className="xa-head" data-ascii-mask>
            <div className="xa-brand">
              <FluidWordmark text="superShell" className="xa-brand__name" logo={BRAND_LOGO} />
            </div>
            <span className="xa-keyhint">Esc · 返回 / Enter · 下一步 / 点击 · 修改</span>
          </header>

          <section className="xa-stage" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
                {phase === "menu" && (
                  <motion.div
                    key="menu"
                    className="xa-block"
                    data-ascii-mask
                    ref={(node) => {
                      if (!node) return;
                      const index = returnFocusRef.current;
                      if (index < 0) return;
                      returnFocusRef.current = -1;
                      requestAnimationFrame(() => menuItemRefs.current[index]?.focus());
                    }}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.2 }}
                  >
                    <p className="xa-line xa-line--cmd">
                      <span className="xa-prompt" aria-hidden>
                        ➜
                      </span>
                      欢迎回来
                    </p>

                    <div className="xa-menu" role="listbox" aria-label="选择登录或注册">
                      {menuItems.map((item, index) => (
                        <button
                          key={item.id}
                          ref={(node) => {
                            menuItemRefs.current[index] = node;
                          }}
                          type="button"
                          role="option"
                          aria-selected={menuIndex === index}
                          className={cn("xa-menu__item", menuIndex === index && "is-active")}
                          onMouseEnter={() => setMenuIndex(index)}
                          onFocus={() => setMenuIndex(index)}
                          onClick={item.run}
                        >
                          <span className="xa-menu__marker" aria-hidden>
                            {menuIndex === index ? "›" : ""}
                          </span>
                          <span className="xa-menu__text">
                            <span className="xa-menu__title">{item.title}</span>
                            <span className="xa-menu__hint">{item.hint}</span>
                          </span>
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}

                {(phase === "login" || phase === "bind") && (
                  <motion.form
                    key={stageKey}
                    className="xa-block xa-form"
                    data-ascii-mask
                    onSubmit={handleFormSubmit}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.2 }}
                    noValidate
                  >
                    <p className="xa-line xa-line--cmd">
                      <span className="xa-prompt" aria-hidden>
                        ➜
                      </span>
                      <button
                        type="button"
                        className="xa-cmdlink"
                        onClick={backToMenu}
                        disabled={submitting}
                        title="返回开始使用"
                      >
                        {phase === "bind" ? "绑定官网账号" : "登录"}
                      </button>
                    </p>

                    <div className="xa-steps">
                      <div className={itemClass(phase === "login" && loginStep === "username")}>
                        {phase === "login" && loginStep === "username"
                          ? inputRow({
                              id: "xa-login-username",
                              ref: loginUserRef,
                              label: "用户名",
                              value: username,
                              onChange: setUsername,
                              placeholder: "输入用户名",
                              autoComplete: "username",
                              onContinue: advanceLogin,
                              error: fieldError || formError,
                            })
                          : echoRow("用户名", username, () => {
                              clearMessages();
                              setPhase("login");
                              setLoginStep("username");
                            })}
                      </div>

                      {passwordVisible && (phase !== "login" || loginStep === "password" || password !== "") && (
                        <div className={itemClass(phase === "login" && loginStep === "password")}>
                          {phase === "login" && loginStep === "password"
                            ? inputRow({
                                id: "xa-login-password",
                                ref: loginPassRef,
                                label: "密码",
                                value: password,
                                onChange: setPassword,
                                placeholder: "输入密码",
                                type: "password",
                                autoComplete: "current-password",
                                onContinue: advanceLogin,
                                error: fieldError || formError,
                              })
                            : echoRow(
                                "密码",
                                "••••••••",
                                () => {
                                  clearMessages();
                                  setPhase("login");
                                  setLoginStep("password");
                                },
                                true,
                              )}
                        </div>
                      )}

                      {phase === "bind" && (
                        <div className={itemClass(true)}>
                          <div className="xa-step">
                            <p className="xa-note">该账号已在官网存在，请输入官网密码完成绑定。</p>
                            {inputRow({
                              id: "xa-website-password",
                              ref: websiteRef,
                              label: "官网密码",
                              value: websitePassword,
                              onChange: setWebsitePassword,
                              placeholder: "输入官网密码",
                              type: "password",
                              autoComplete: "current-password",
                              onContinue: () => void submitBind(),
                              error: fieldError || formError,
                            })}
                          </div>
                        </div>
                      )}
                    </div>

                    {submitting && (
                      <p className="xa-line xa-line--progress">
                        <span className="xa-spinner" aria-hidden />
                        {phase === "bind" ? "正在绑定…" : "正在登录…"}
                      </p>
                    )}
                  </motion.form>
                )}

                {phase === "register" && (
                  <motion.form
                    key="register"
                    className="xa-block xa-form"
                    data-ascii-mask
                    onSubmit={handleFormSubmit}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -6 }}
                    transition={reduced ? { duration: 0 } : { duration: 0.2 }}
                    noValidate
                  >
                    <p className="xa-line xa-line--cmd">
                      <span className="xa-prompt" aria-hidden>
                        ➜
                      </span>
                      <button
                        type="button"
                        className="xa-cmdlink"
                        onClick={backToMenu}
                        disabled={submitting}
                        title="返回开始使用"
                      >
                        注册
                      </button>
                    </p>

                    <div className="xa-steps">
                      {Array.from({ length: regReached + 1 }, (_, step) => {
                        const active = step === regStep;
                        const edit = () => {
                          clearMessages();
                          setRegStep(step);
                        };
                        let content: ReactNode = null;
                        if (step === 0) {
                          content = active
                            ? inputRow({
                                id: "xa-reg-username",
                                ref: regUserRef,
                                label: "用户名",
                                value: username,
                                onChange: setUsername,
                                placeholder: "3~16 位字母、数字、_ . -",
                                autoComplete: "username",
                                onContinue: advanceRegister,
                                error: fieldError || formError,
                              })
                            : echoRow("用户名", username, edit);
                        } else if (step === 1) {
                          content = active
                            ? inputRow({
                                id: "xa-reg-nickname",
                                ref: regNickRef,
                                label: "昵称",
                                value: nickname,
                                onChange: setNickname,
                                placeholder: "输入昵称",
                                autoComplete: "nickname",
                                onContinue: advanceRegister,
                                error: fieldError || formError,
                              })
                            : echoRow("昵称", nickname, edit);
                        } else if (step === 2) {
                          content = active
                            ? inputRow({
                                id: "xa-reg-password",
                                ref: regPassRef,
                                label: "密码",
                                value: password,
                                onChange: setPassword,
                                placeholder: "6~18 位，含字母和数字",
                                type: "password",
                                autoComplete: "new-password",
                                onContinue: advanceRegister,
                                error: fieldError || formError,
                                extra: rulesLine,
                              })
                            : password
                              ? echoRow("密码", "••••••••", edit, true)
                              : null;
                        } else if (step === 3) {
                          content = active
                            ? inputRow({
                                id: "xa-reg-confirm",
                                ref: regConfirmRef,
                                label: "确认密码",
                                value: confirm,
                                onChange: setConfirm,
                                placeholder: "再次输入密码",
                                type: "password",
                                autoComplete: "new-password",
                                onContinue: advanceRegister,
                                error: fieldError || formError,
                              })
                            : confirm
                              ? echoRow("确认密码", "••••••••", edit, true)
                              : null;
                        }
                        if (!content) return null;
                        return (
                          <div key={step} className={itemClass(active)}>
                            {content}
                          </div>
                        );
                      })}
                    </div>

                    {submitting && (
                      <p className="xa-line xa-line--progress">
                        <span className="xa-spinner" aria-hidden />
                        正在创建账号…
                      </p>
                    )}
                  </motion.form>
                )}
              </AnimatePresence>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}
