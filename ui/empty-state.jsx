import { cn } from "./utils";

/** Empty / no-results placeholder. Server-safe. */
export function EmptyState({ icon, title = "Sin resultados", description, action, className }) {
  return (
    <div className={cn("d-flex flex-column align-items-center justify-content-center gap-2 px-4 py-5 text-center", className)}>
      {icon && <div className="mb-2 text-body-secondary">{icon}</div>}
      <p className="mb-0 fw-semibold">{title}</p>
      {description && <p className="mb-0 small text-body-secondary" style={{ maxWidth: "24rem" }}>{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export default EmptyState;
