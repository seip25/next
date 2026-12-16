import { cn } from "./utils";

const tones = {
  info: "alert-info",
  success: "alert-success",
  warning: "alert-warning",
  danger: "alert-danger",
  primary: "alert-primary",
  accent: "alert-accent",
  neutral: "alert-secondary",
};

/** Material Alert banner (Bootstrap .alert + @seip/bootstrap-material accent border). Server-safe. */
export function Alert({ tone = "info", title, icon, action, className, children, ...props }) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("alert d-flex align-items-start gap-3 mb-0 py-3", tones[tone] || tones.info, className)}
      {...props}
    >
      {icon && <span className="mt-1 flex-shrink-0">{icon}</span>}
      <div className="flex-grow-1 small">
        {title && <div className="fw-semibold">{title}</div>}
        {children && <div className={title ? "mt-1" : undefined}>{children}</div>}
      </div>
      {action}
    </div>
  );
}

export default Alert;
