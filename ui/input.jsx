"use client";
import { useId, useState } from "react";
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
 * Uses `.mdl-textfield` floating/underlined Material style by default (`material = true`);
 * pass `material={false}` for standard boxed Bootstrap `.form-control`.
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
  material = true,
  passwordToggle = true,
  type = "text",
  placeholder,
  required,
  ref,
  ...props
}) {
  const autoId = useId();
  const inputId = id || autoId;
  const [showPassword, setShowPassword] = useState(false);

  const isPassword = type === "password";
  const resolvedType = isPassword && passwordToggle !== false && showPassword ? "text" : type;

  const effectiveRightIcon =
    rightIcon ||
    (isPassword && passwordToggle !== false ? (
      <button
        type="button"
        onClick={() => setShowPassword((v) => !v)}
        aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
        title={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
        className="btn btn-link p-0 border-0 text-body-secondary d-inline-flex align-items-center"
        tabIndex={-1}
      >
        <span className="material-icons" style={{ fontSize: 18 }} aria-hidden="true">
          {showPassword ? "visibility_off" : "visibility"}
        </span>
      </button>
    ) : null);

  const sizeClass = size === "sm" ? "form-control-sm" : size === "lg" ? "form-control-lg" : "";

  if (material) {
    const hasLabel = Boolean(label);
    return (
      <div
        className={cn(
          "mdl-textfield",
          hasLabel ? "mb-2" : "seip-mdl-nolabel mb-0",
          leftIcon && "seip-mdl-has-left",
          effectiveRightIcon && "seip-mdl-has-right",
          className
        )}
      >
        {leftIcon && <span className="seip-mdl-icon-left">{leftIcon}</span>}
        <input
          ref={ref}
          id={inputId}
          type={resolvedType}
          required={required}
          placeholder={hasLabel ? " " : placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={cn("form-control", sizeClass, error && "is-invalid", inputClassName)}
          {...props}
        />
        {hasLabel && (
          <label htmlFor={inputId} className="mdl-label">
            {label}
            {required && <span className="ms-1 text-danger" aria-hidden="true">*</span>}
          </label>
        )}
        {effectiveRightIcon && <span className="seip-mdl-icon-right">{effectiveRightIcon}</span>}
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
          type={resolvedType}
          required={required}
          placeholder={placeholder}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={cn(
            "form-control",
            sizeClass,
            error && "is-invalid",
            leftIcon && "seip-input-has-left",
            effectiveRightIcon && "seip-input-has-right",
            inputClassName
          )}
          {...props}
        />
        {effectiveRightIcon && <span className="seip-input-icon-right">{effectiveRightIcon}</span>}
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
