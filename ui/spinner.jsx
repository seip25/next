import { cn } from "./utils";

const dims = {
  xs: { width: "0.8rem", height: "0.8rem" },
  sm: { width: "1rem", height: "1rem" },
  md: { width: "1.5rem", height: "1.5rem" },
  lg: { width: "2rem", height: "2rem" },
  xl: { width: "3rem", height: "3rem" },
};

/** Loading spinner (Bootstrap spinner-border). Server-safe. */
export function Spinner({ size = "md", className, style, label = "Cargando", ...props }) {
  const isSm = size === "xs" || size === "sm";
  return (
    <span
      role="status"
      aria-label={label || undefined}
      className={cn("spinner-border flex-shrink-0", isSm && "spinner-border-sm", className)}
      style={{ ...(dims[size] || dims.md), ...style }}
      {...props}
    >
      {label ? <span className="visually-hidden">{label}</span> : null}
    </span>
  );
}

export default Spinner;
