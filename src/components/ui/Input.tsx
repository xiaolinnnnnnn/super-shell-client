import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "../../utils/cn";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: string;
  invalid?: boolean;
  mono?: boolean;
  suffix?: ReactNode;
}

export const Input = forwardRef<HTMLInputElement, InputProps>(function Input(
  { icon, invalid = false, mono = false, suffix, className, ...rest },
  ref,
) {
  return (
    <div
      className={cn(
        "xl-input",
        invalid && "is-invalid",
        mono && "xl-input--mono",
        className,
      )}
    >
      {icon && <i className={cn("codicon", `codicon-${icon}`)} aria-hidden />}
      <input ref={ref} {...rest} aria-invalid={invalid || undefined} />
      {suffix && <span className="xl-input__suffix">{suffix}</span>}
    </div>
  );
});

interface TextAreaProps
  extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}

export const TextArea = forwardRef<HTMLTextAreaElement, TextAreaProps>(
  function TextArea({ invalid = false, className, ...rest }, ref) {
    return (
      <textarea
        ref={ref}
        {...rest}
        aria-invalid={invalid || undefined}
        className={cn("xl-textarea", invalid && "is-invalid", className)}
      />
    );
  },
);
