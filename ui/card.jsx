import { cn } from "./utils";

/** Material Card container (Bootstrap .card + @seip/bootstrap-material elevation). Server-safe. */
export function Card({ className, interactive = false, as: Tag = "div", ...props }) {
  return (
    <Tag
      className={cn("card", interactive && "mdl-card-hover", className)}
      {...props}
    />
  );
}

export function CardHeader({ className, title, description, action, children, ...props }) {
  return (
    <div className={cn("card-header d-flex align-items-start justify-content-between gap-3", className)} {...props}>
      <div className="d-flex flex-column gap-1">
        {title && <h3 className="h6 mb-0 fw-semibold">{title}</h3>}
        {description && <p className="mb-0 small text-body-secondary">{description}</p>}
        {children}
      </div>
      {action}
    </div>
  );
}

export function CardTitle({ className, as: Tag = "h3", ...props }) {
  return <Tag className={cn("card-title h5 mb-1 fw-medium", className)} {...props} />;
}

export function CardDescription({ className, ...props }) {
  return <p className={cn("mb-0 small text-body-secondary", className)} {...props} />;
}

export function CardBody({ className, ...props }) {
  return <div className={cn("card-body", className)} {...props} />;
}

export function CardFooter({ className, ...props }) {
  return <div className={cn("card-footer justify-content-start gap-2", className)} {...props} />;
}

/** KPI / stat card: <StatCard label="Ventas" value="$12.400" delta="+8%" trend="up" /> */
export function StatCard({ label, value, delta, trend, icon, className }) {
  return (
    <Card className={cn("h-100", className)}>
      <div className="card-body">
        <div className="d-flex align-items-center justify-content-between small text-body-secondary">
          <span>{label}</span>
          {icon}
        </div>
        <div className="mt-2 fs-4 fw-semibold seip-tabular text-body-emphasis">{value}</div>
        {delta && (
          <div
            className={cn(
              "mt-1 small fw-medium",
              trend === "down" ? "text-danger" : trend === "up" ? "text-success" : "text-body-secondary"
            )}
          >
            {delta}
          </div>
        )}
      </div>
    </Card>
  );
}

export default Card;
