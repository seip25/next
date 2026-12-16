import { useId } from "react";
import { cn } from "./utils";
import { Field } from "./input";

/**
 * Native <select> styled with Bootstrap 5 + @seip/bootstrap-material. Server-safe.
 * @param {{options?: Array<string|{value: any, label: string, disabled?: boolean}>, placeholder?: string}} props
 */
export function Select({
  id,
  label,
  hint,
  error,
  options = [],
  placeholder,
  className,
  inputClassName,
  size = "md",
  required,
  children,
  ref,
  ...props
}) {
  const autoId = useId();
  const selectId = id || props.name || autoId;
  const sizeClass = size === "sm" ? "form-select-sm" : size === "lg" ? "form-select-lg" : "";
  return (
    <Field id={selectId} label={label} hint={hint} error={error} required={required} className={className}>
      <select
        ref={ref}
        id={selectId}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${selectId}-error` : hint ? `${selectId}-hint` : undefined}
        className={cn("form-select", sizeClass, error && "is-invalid", inputClassName)}
        {...props}
      >
        {placeholder !== undefined && <option value="">{placeholder}</option>}
        {options.map((opt) => {
          const o = typeof opt === "object" ? opt : { value: opt, label: String(opt) };
          return (
            <option key={String(o.value)} value={o.value} disabled={o.disabled}>
              {o.label}
            </option>
          );
        })}
        {children}
      </select>
    </Field>
  );
}

export default Select;
