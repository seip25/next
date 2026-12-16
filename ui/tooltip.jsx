import { cn } from "./utils";

const sides = {
  top: "seip-tooltip-top",
  bottom: "seip-tooltip-bottom",
  left: "seip-tooltip-left",
  right: "seip-tooltip-right",
};

/**
 * CSS-only tooltip (hover and keyboard focus). Server-safe, zero JS.
 * <Tooltip content="Eliminar"><Button size="icon">🗑</Button></Tooltip>
 */
export function Tooltip({ content, side = "top", className, children }) {
  return (
    <span className="seip-tooltip-wrap">
      {children}
      <span role="tooltip" className={cn("seip-tooltip-bubble", sides[side] || sides.top, className)}>
        {content}
      </span>
    </span>
  );
}

export default Tooltip;
