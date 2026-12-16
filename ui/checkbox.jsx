import { useId } from "react";
import { cn } from "./utils";

/** Checkbox with label and description (Bootstrap + Material form-check). Server-safe. */
export function Checkbox({ id, label, description, error, accent = false, className, ref, ...props }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className={cn("form-check", accent && "form-check-accent", className)}>
      <input
        ref={ref}
        id={inputId}
        type="checkbox"
        aria-invalid={error ? true : undefined}
        className={cn("form-check-input", error && "is-invalid")}
        {...props}
      />
      {(label || description || error) && (
        <div>
          {label && (
            <label htmlFor={inputId} className="form-check-label fw-medium">
              {label}
            </label>
          )}
          {description && <div className="form-text mt-0 small">{description}</div>}
          {error && (
            <div role="alert" className="invalid-feedback d-block mt-0 small">
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Radio option. Group several with the same `name`. Server-safe. */
export function Radio({ id, label, description, accent = false, className, ref, ...props }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className={cn("form-check", accent && "form-check-accent", className)}>
      <input ref={ref} id={inputId} type="radio" className="form-check-input" {...props} />
      <div>
        {label && (
          <label htmlFor={inputId} className="form-check-label fw-medium">
            {label}
          </label>
        )}
        {description && <div className="form-text mt-0 small">{description}</div>}
      </div>
    </div>
  );
}

/**
 * Material Toggle switch (Bootstrap .form-switch styled by @seip/bootstrap-material). Server-safe.
 */
export function Switch({ id, label, description, accent = false, className, ref, ...props }) {
  const autoId = useId();
  const inputId = id || autoId;
  return (
    <div className={cn("form-check form-switch", accent && "form-check-accent", className)}>
      <input ref={ref} id={inputId} type="checkbox" role="switch" className="form-check-input" {...props} />
      {(label || description) && (
        <div>
          {label && (
            <label htmlFor={inputId} className="form-check-label fw-medium">
              {label}
            </label>
          )}
          {description && <div className="form-text mt-0 small">{description}</div>}
        </div>
      )}
    </div>
  );
}

export default Checkbox;
