import { cn } from "./utils";

/** Placeholder block while content loads. Server-safe (ideal in loading.js). */
export function Skeleton({ className, style, ...props }) {
  return <div aria-hidden="true" className={cn("seip-skeleton", className)} style={style} {...props} />;
}

/** Several text lines; the last one is shorter. */
export function SkeletonText({ lines = 3, className }) {
  return (
    <div className={cn("d-flex flex-column gap-2", className)}>
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton
          key={i}
          style={{ height: "1rem", width: i === lines - 1 && lines > 1 ? "66%" : "100%" }}
        />
      ))}
    </div>
  );
}

export default Skeleton;
