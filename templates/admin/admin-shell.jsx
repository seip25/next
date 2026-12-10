"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge, Button, Drawer, ThemeToggle, cn } from "{{UI_IMPORT}}";

function SidebarContent({ user, menu, pathname, logoutAction, onNavigate }) {
  const isOverview = pathname === "/admin";
  const isLogs = pathname === "/admin/logs" || pathname.startsWith("/admin/logs/");

  return (
    <div className="flex h-full flex-col justify-between gap-6">
      <div className="space-y-6">
        <div className="flex items-center justify-between gap-2 px-2">
          <Link href="/admin" onClick={onNavigate} className="flex items-center gap-2.5 text-sm font-semibold tracking-tight text-fg">
            <span className="inline-flex size-7 items-center justify-center rounded-ui bg-primary text-xs font-bold text-primary-fg">
              S
            </span>
            <span>Panel Admin</span>
          </Link>
          <ThemeToggle />
        </div>

        <nav aria-label="Navegación principal" className="space-y-1">
          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">Sistema</p>
          <Link
            href="/admin"
            onClick={onNavigate}
            aria-current={isOverview ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-ui px-2.5 py-2 text-sm font-medium transition-colors",
              isOverview ? "bg-primary/10 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg"
            )}
          >
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 13h4l3-8 4 14 3-6h4" />
            </svg>
            <span>Resumen y métricas</span>
          </Link>
          <Link
            href="/admin/logs"
            onClick={onNavigate}
            aria-current={isLogs ? "page" : undefined}
            className={cn(
              "flex items-center gap-2.5 rounded-ui px-2.5 py-2 text-sm font-medium transition-colors",
              isLogs ? "bg-primary/10 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg"
            )}
          >
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
            </svg>
            <span>Logs del sistema</span>
          </Link>
        </nav>

        <nav aria-label="Modelos" className="space-y-1">
          <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
            Modelos ({menu.length})
          </p>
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
                  "flex items-center justify-between gap-2 rounded-ui px-2.5 py-2 text-sm font-medium transition-colors",
                  active ? "bg-primary/10 text-primary" : "text-muted hover:bg-surface-2 hover:text-fg"
                )}
              >
                <span className="truncate">{item.label}</span>
                <span className="text-[11px] font-mono opacity-70">{item.table}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="space-y-3 border-t border-border pt-4">
        <div className="px-2 space-y-1">
          <p className="truncate text-xs font-medium text-fg" title={user?.email}>
            {user?.email || "Admin"}
          </p>
          <Badge tone={user?.role === "superadmin" ? "primary" : "neutral"}>{user?.role || "admin"}</Badge>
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
    <div className="min-h-dvh bg-surface-2/40 text-fg lg:flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-border lg:bg-surface lg:p-4">
        <SidebarContent user={user} menu={menu} pathname={pathname} logoutAction={logoutAction} />
      </aside>

      {/* Mobile topbar */}
      <div className="sticky top-0 z-30 flex items-center justify-between border-b border-border bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <Button variant="outline" size="sm" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          <span>Menú</span>
        </Button>
        <span className="text-sm font-semibold">Panel Admin</span>
        <ThemeToggle />
      </div>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} side="left" title="Panel Admin">
        <SidebarContent
          user={user}
          menu={menu}
          pathname={pathname}
          logoutAction={logoutAction}
          onNavigate={() => setMobileOpen(false)}
        />
      </Drawer>

      <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-6xl space-y-6">{children}</div>
      </main>
    </div>
  );
}

export default AdminShell;
