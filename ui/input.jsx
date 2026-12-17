"use client";
import { useId, useState } from "react";
import { cn, focusRing } from "./utils";

export const controlClasses = cn(
  "w-full rounded-ui border border-border bg-surface px-3 text-sm text-fg placeholder:text-muted transition-colors",
  "disabled:cursor-not-allowed disabled:opacity-60 read-only:bg-surface-2",
  "aria-invalid:border-danger aria-invalid:focus-visible:ring-danger",
  focusRing
);

/**
 * Label + control + hint/error wrapper.
 * Used by Input, Textarea, Select and FileUpload; use it for your own controls too.
 */
export function Field({ id, label, hint, error, required, className, children }) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      {label && (
        <label htmlFor={id} className="text-sm font-medium text-fg">
          {label}
          {required && <span className="ml-0.5 text-danger" aria-hidden="true">*</span>}
        </label>
      )}
      {children}
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">{error}</p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-xs text-muted">{hint}</p>
      ) : null}
    </div>
  );
}

function describedBy(id, error, hint) {
  return error ? `${id}-error` : hint ? `${id}-hint` : undefined;
}

const EyeIcon = () => (
  <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const EyeOffIcon = () => (
  <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
    <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
    <path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143" />
    <path d="m2 2 20 20" />
  </svg>
);

/**
 * Text input with label, hint, error, icons, and automatic password visibility toggle.
 * Pair it with errorFor(state.errors, "email") from ./utils.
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
  required,
  type = "text",
  passwordToggle = true,
  ref,
  ...props
}) {
  const autoId = useId();
  const inputId = id || autoId;
  const isPassword = type === "password" && passwordToggle && !rightIcon;
  const [showPassword, setShowPassword] = useState(false);
  const resolvedType = isPassword && showPassword ? "text" : type;
  const height = size === "sm" ? "h-8" : size === "lg" ? "h-12 text-base" : "h-10";

  return (
    <Field id={inputId} label={label} hint={hint} error={error} required={required} className={className}>
      <div className="relative">
        {leftIcon && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-muted">{leftIcon}</span>}
        <input
          ref={ref}
          id={inputId}
          type={resolvedType}
          required={required}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(inputId, error, hint)}
          className={cn(controlClasses, height, leftIcon && "pl-9", (rightIcon || isPassword) && "pr-9", inputClassName)}
          {...props}
        />
        {isPassword ? (
          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
            aria-pressed={showPassword}
            title={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
            className="absolute inset-y-0 right-1.5 my-auto inline-flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-surface-2 hover:text-fg"
          >
            {showPassword ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        ) : rightIcon ? (
          <span className="absolute inset-y-0 right-3 flex items-center text-muted">{rightIcon}</span>
        ) : null}
      </div>
    </Field>
  );
}

/** Multi-line text. */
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
        className={cn(controlClasses, "py-2 resize-y min-h-20", inputClassName)}
        {...props}
      />
    </Field>
  );
}

export default Input;
