import { cn } from "./utils";
import { Spinner } from "./spinner";

const variants = {
  // Raised (elevated, high emphasis)
  primary: "btn-primary",
  secondary: "btn-secondary",
  accent: "btn-accent",
  light: "btn-light",
  dark: "btn-dark",
  // Tonal (medium emphasis: secondary actions next to a primary one) — @seip/bootstrap-material 1.0.1+
  tonal: "btn-tonal",
  "tonal-secondary": "btn-tonal-secondary",
  "tonal-accent": "btn-tonal-accent",
  // Outlined (1px Material border)
  outline: "seip-btn-outline",
  "outline-primary": "btn-outline-primary",
  "outline-secondary": "btn-outline-secondary",
  "outline-accent": "btn-outline-accent",
  "outline-success": "btn-outline-success",
  "outline-warning": "btn-outline-warning",
  "outline-danger": "btn-outline-danger",
  "outline-info": "btn-outline-info",
  // Flat (text buttons, low emphasis)
  ghost: "btn-flat",
  flat: "btn-flat",
  "flat-primary": "btn-flat btn-flat-primary",
  "flat-secondary": "btn-flat btn-flat-secondary",
  "flat-accent": "btn-flat btn-flat-accent",
  link: "btn-flat btn-flat-primary",
  "link-accent": "btn-flat btn-flat-accent",
  // Semantic
  success: "btn-success",
  warning: "btn-warning",
  danger: "btn-danger",
  info: "btn-info",
  "danger-ghost": "seip-btn-danger-ghost",
  "danger-outline": "seip-btn-danger-outline",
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
  "fab-plain": "btn-fab btn-fab-plain",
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
