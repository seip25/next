import { cn } from "./utils";

const tones = {
  neutral: "seip-badge-neutral",
  primary: "seip-badge-primary",
  success: "seip-badge-success",
  warning: "seip-badge-warning",
  danger: "seip-badge-danger",
  info: "seip-badge-info",
};

/** Status pill. Server-safe. <Badge tone="success" dot>Activo</Badge> */
export function Badge({ tone = "neutral", dot = false, className, children, ...props }) {
  return (
    <span className={cn("seip-badge", tones[tone] || tones.neutral, className)} {...props}>
      {dot && <span className="seip-badge-dot" aria-hidden="true" />}
      {children}
    </span>
  );
}

export default Badge;
