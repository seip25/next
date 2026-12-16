import { cn } from "./utils";
import { Spinner } from "./spinner";

const variants = {
  primary: "btn-primary",
  accent: "btn-accent",
  secondary: "btn-secondary",
  outline: "seip-btn-outline",
  ghost: "btn-flat",
  flat: "btn-flat",
  "flat-primary": "btn-flat btn-flat-primary",
  "flat-accent": "btn-flat btn-flat-accent",
  danger: "btn-danger",
  "danger-ghost": "seip-btn-danger-ghost",
  "danger-outline": "seip-btn-danger-outline",
  success: "btn-success",
  warning: "btn-warning",
  light: "btn-light",
  link: "btn-flat btn-flat-primary",
  "link-accent": "btn-flat btn-flat-accent",
};

const sizes = {
  xs: "seip-btn-xs",
  sm: "btn-sm",
  md: "",
  lg: "btn-lg",
  icon: "btn-icon",
  "icon-sm": "btn-icon",
  fab: "btn-fab",
  "fab-mini": "btn-fab btn-fab-mini",
};

/**
 * Class names of a Bootstrap + @seip/bootstrap-material button. Server-safe.
 * <Link href="/new" className={buttonClasses({ variant: "outline" })}>Nuevo</Link>
 */
export function buttonClasses({ variant = "primary", size = "md", block = false, className } = {}) {
  return cn(
    "btn text-nowrap",
    variants[variant] || variants.primary,
    sizes[size] || sizes.md,
    block && "w-100",
    className
  );
}

/**
 * Material Bootstrap Button. Server-safe (works in Server Components and <form action={...}>).
 */
export function Button({
  variant,
  size,
  block,
  loading = false,
  disabled,
  leftIcon,
  rightIcon,
  className,
  children,
  type = "button",
  ref,
  ...props
}) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={buttonClasses({ variant, size, block, className })}
      {...props}
    >
      {loading ? <Spinner size="xs" label="" /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
}

export default Button;
