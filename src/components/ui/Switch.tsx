import { useId } from "react";
import { cn } from "../../utils/cn";

interface SwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
  description?: string;
  disabled?: boolean;
}

/** 开关：用于设置项，role=switch + 键盘可操作 */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled = false,
}: SwitchProps) {
  const id = useId();

  return (
    <div className={cn("xl-switch-field", disabled && "is-disabled")}>
      <div className="xl-switch-field__text">
        <label className="xl-switch-field__label" htmlFor={id}>
          {label}
        </label>
        {description && (
          <p className="xl-switch-field__desc">{description}</p>
        )}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        className={cn("xl-switch", checked && "is-on")}
        onClick={() => onChange(!checked)}
      >
        <span className="xl-switch__thumb" aria-hidden />
      </button>
    </div>
  );
}
