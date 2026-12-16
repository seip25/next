import { useId } from "react";
import { cn } from "./utils";

export const controlClasses = "form-control";

/**
 * Label + control + hint/error wrapper (Bootstrap 5 + @seip/bootstrap-material). Server-safe.
 */
export function Field({ id, label, hint, error, required, className, children }) {
  return (
    <div className={cn("d-flex flex-column gap-1", className)}>
      {label && (
        <label htmlFor={id} className="form-label mb-0 fw-medium small">
          {label}
          {required && <span className="ms-1 text-danger" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <div id={`${id}-error`} role="alert" className="invalid-feedback d-block mt-0 small">
          {error}
        </div>
      ) : hint ? (
        <div id={`${id}-hint`} className="form-text mt-0 small">
          {hint}
        </div>
      ) : null}
    </div>
  );
}

function describedBy(id, error, hint) {
  return error ? `${id}-error` : hint ? `${id}-hint` : undefined;
}

/**
 * Text input with Bootstrap 5 + @seip/bootstrap-material styling.
 * Pass `material` to use `.mdl-textfield` floating underlined style.
 */
export function Input({
  id,
  label,
  hint,
  error,
  leftIcon,
  rightIcon,
  className,
  inputClassName,
  size = "md",
  material = false,
  required,
  ref,
  ...props
}) {
  const autoId = useId();
  const inputId = id || autoId;
  const sizeClass = size === "sm" ? "form-control-sm" : size === "lg" ? "form-control-lg" : "";

  if (material && !leftIcon && !rightIcon) {
    return (
      <div className={cn("mdl-textfield mb-2", className)}>
        <input
          ref={ref}
          id={inputId}
          required={required}
          placeholder=" "
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={cn("form-control", sizeClass, error && "is-invalid", inputClassName)}
          {...props}
        />
        {label && (
          <label htmlFor={inputId} className="mdl-label">
            {label}
            {required && <span className="ms-1 text-danger" aria-hidden="true">*</span>}
          </label>
        )}
        <span className="mdl-bar" />
        {error ? (
          <span id={`${inputId}-error`} role="alert" className="mdl-error d-block">{error}</span>
        ) : hint ? (
          <span id={`${inputId}-hint`} className="mdl-helper">{hint}</span>
        ) : null}
      </div>
    );
  }

  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} className={className}>
      <div className="seip-input-wrap">
        {leftIcon && <span className="seip-input-icon-left">{leftIcon}</span>}
        <input
          ref={ref}
          id={inputId}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={cn(
            "form-control",
            sizeClass,
            error && "is-invalid",
            leftIcon && "seip-input-has-left",
            rightIcon && "seip-input-has-right",
            inputClassName
          )}
          {...props}
        />
        {rightIcon && <span className="seip-input-icon-right">{rightIcon}</span>}
      </div>
    </Field>
  );
}

/** Multi-line textarea. Server-safe. */
export function Textarea({ id, label, hint, error, className, inputClassName, rows = 4, required, ref, ...props }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} className={className}>
      <textarea
        ref={ref}
        id={inputId}
        rows={rows}
        required={required}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(inputId, error, hint)}
        className={cn("form-control", error && "is-invalid", inputClassName)}
        {...props}
      />
    </Field>
  );
}

export default Input;
