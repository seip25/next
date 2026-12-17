"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge, Button, Drawer, ThemeToggle, cn } from "{{UI_IMPORT}}";

function SidebarContent({ user, menu, pathname, logoutAction, onNavigate, inDrawer = false }) {
  const isOverview = pathname === "/admin";
  const isLogs = pathname === "/admin/logs" || pathname.startsWith("/admin/logs/");

  return (
    <div className="flex h-full flex-col justify-between gap-6">
      <div className="flex flex-col gap-6">
        {!inDrawer && (
          <div className="flex items-center justify-between gap-2 px-1">
            <Link
              href="/admin"
              onClick={onNavigate}
              className="flex items-center gap-2.5 text-sm font-semibold text-fg hover:opacity-90"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-ui bg-primary text-xs font-bold text-primary-fg">
                S
              </span>
              <span>Panel Admin</span>
            </Link>
            <ThemeToggle />
          </div>
        )}

        <nav aria-label="Navegación principal" className="flex flex-col gap-1">
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Sistema
          </div>
          <Link
            href="/admin"
            onClick={onNavigate}
            aria-current={isOverview ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-ui px-2.5 py-2 text-sm transition-colors",
              isOverview
                ? "bg-primary text-primary-fg font-medium shadow-xs"
                : "text-muted hover:bg-surface-2 hover:text-fg"
            )}
          >
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M3 3v18h18" />
              <path d="m19 9-5 5-4-4-3 3" />
            </svg>
            <span>Resumen y métricas</span>
          </Link>
          <Link
            href="/admin/logs"
            onClick={onNavigate}
            aria-current={isLogs ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-ui px-2.5 py-2 text-sm transition-colors",
              isLogs
                ? "bg-primary text-primary-fg font-medium shadow-xs"
                : "text-muted hover:bg-surface-2 hover:text-fg"
            )}
          >
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
              <path d="M8 7h8" />
              <path d="M8 11h8" />
              <path d="M8 15h4" />
            </svg>
            <span>Logs del sistema</span>
          </Link>
        </nav>

        <nav aria-label="Modelos" className="flex flex-col gap-1">
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Modelos ({menu.length})
          </div>
          {menu.map((item) => {
            const href = `/admin/models/${item.slug}`;
            const active = pathname === href || pathname.startsWith(`${href}/`);
            return (
              <Link
                key={item.slug}
                href={href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex items-center justify-between gap-2 rounded-ui px-2.5 py-2 text-sm transition-colors",
                  active
                    ? "bg-primary text-primary-fg font-medium shadow-xs"
                    : "text-muted hover:bg-surface-2 hover:text-fg"
                )}
              >
                <span className="truncate">{item.label}</span>
                <span className={cn("font-mono text-xs", active ? "opacity-85" : "text-muted")}>{item.table}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <div className="flex flex-col gap-1 px-1">
          <div className="truncate text-sm font-medium text-fg" title={user?.email}>
            {user?.email || "Admin"}
          </div>
          <div>
            <Badge tone={user?.role === "superadmin" ? "primary" : "neutral"}>{user?.role || "admin"}</Badge>
          </div>
        </div>
        <form action={logoutAction}>
          <Button type="submit" variant="outline" size="sm" block>
            Cerrar sesión
          </Button>
        </form>
      </div>
    </div>
  );
}

export function AdminShell({ user, menu = [], logoutAction, children }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-dvh flex flex-col bg-surface-2/40 lg:flex-row">
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-border lg:bg-surface lg:p-4">
        <SidebarContent user={user} menu={menu} pathname={pathname} logoutAction={logoutAction} />
      </aside>

      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="4" x2="20" y1="6" y2="6" />
              <line x1="4" x2="20" y1="12" y2="12" />
              <line x1="4" x2="20" y1="18" y2="18" />
            </svg>
          </Button>
          <span className="text-sm font-semibold text-fg">Panel Admin</span>
        </div>
        <ThemeToggle />
      </header>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} side="left" title="Panel Admin">
        <SidebarContent
          user={user}
          menu={menu}
          pathname={pathname}
          logoutAction={logoutAction}
          onNavigate={() => setMobileOpen(false)}
          inDrawer
        />
      </Drawer>

      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-6xl space-y-6">{children}</div>
      </main>
    </div>
  );
}

export default AdminShell;
