"use client";
import Link from "next/link";
import { cn } from "./utils";

/** Page numbers with ellipsis: [1, "…", 4, 5, 6, "…", 20] */
export function pageRange(page, totalPages, siblings = 1) {
  const total = Math.max(1, totalPages);
  const start = Math.max(2, page - siblings);
  const end = Math.min(total - 1, page + siblings);
  const pages = [1];
  if (start > 2) pages.push("…");
  for (let p = start; p <= end; p++) pages.push(p);
  if (end < total - 1) pages.push("…");
  if (total > 1) pages.push(total);
  return pages;
}

/**
 * Bootstrap Pagination component (callback or link mode).
 */
export function Pagination({ page = 1, totalPages = 1, onPageChange, href, siblings = 1, className, compact = false }) {
  if (totalPages <= 1) return null;
  const go = (p) => onPageChange?.(Math.min(totalPages, Math.max(1, p)));

  const Item = ({ p, children, label, disabled, active }) => (
    <li className={cn("page-item", active && "active", disabled && "disabled")}>
      {href ? (
        disabled ? (
          <span aria-label={label} aria-disabled="true" className="page-link">
            {children}
          </span>
        ) : (
          <Link href={href(p)} aria-label={label} aria-current={active ? "page" : undefined} className="page-link">
            {children}
          </Link>
        )
      ) : (
        <button
          type="button"
          onClick={() => go(p)}
          aria-label={label}
          aria-current={active ? "page" : undefined}
          disabled={disabled}
          className="page-link"
        >
          {children}
        </button>
      )}
    </li>
  );

  return (
    <nav aria-label="Paginación" className={className}>
      <ul className="pagination pagination-sm mb-0">
        <Item p={page - 1} label="Anterior" disabled={page <= 1}>‹</Item>
        {compact ? (
          <li className="page-item disabled">
            <span className="page-link seip-tabular">{page} / {totalPages}</span>
          </li>
        ) : (
          pageRange(page, totalPages, siblings).map((p, i) =>
            p === "…" ? (
              <li key={`e${i}`} className="page-item disabled">
                <span className="page-link">…</span>
              </li>
            ) : (
              <Item key={p} p={p} active={p === page} label={`Página ${p}`}>{p}</Item>
            )
          )
        )}
        <Item p={page + 1} label="Siguiente" disabled={page >= totalPages}>›</Item>
      </ul>
    </nav>
  );
}

export default Pagination;
