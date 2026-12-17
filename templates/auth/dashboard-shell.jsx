"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge, Button, Drawer, ThemeToggle, cn } from "{{UI_IMPORT}}";

/**
 * Menú lateral del panel. Para agregar un item, suma un objeto a la sección que quieras
 * (o crea una sección nueva):
 *   { href: "/dashboard/orders", label: "Pedidos", icon: "receipt_long" }
 * `exact: true` marca el link activo solo en esa ruta exacta; `roles` lo muestra solo a esos roles.
 * `icon` acepta nombres integrados ("home", "person", "admin_panel_settings", "receipt_long", "settings", "bar_chart") o un nodo JSX.
 */
export const DASHBOARD_NAV = [
  {
    title: "General",
    items: [
      { href: "/dashboard", label: "Inicio", icon: "home", exact: true },
      { href: "/dashboard/profile", label: "Mi perfil", icon: "person" },
    ],
  },
  {
    title: "Administración",
    items: [{ href: "/admin", label: "Panel Admin", icon: "admin_panel_settings", roles: ["superadmin", "admin", "viewer"] }],
  },
];

function NavIcon({ name }) {
  if (!name) return <span className="size-4 shrink-0" aria-hidden="true" />;
  if (typeof name !== "string") return <span className="shrink-0">{name}</span>;
  const cls = "size-4 shrink-0";
  switch (name) {
    case "home":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8" />
          <path d="M3 10a2 2 0 0 1 .709-1.528l7-5.999a2 2 0 0 1 2.582 0l7 5.999A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case "person":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" />
          <path d="M20 21a8 8 0 0 0-16 0" />
        </svg>
      );
    case "admin_panel_settings":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
          <path d="m9 12 2 2 4-4" />
        </svg>
      );
    case "receipt_long":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z" />
          <path d="M8 7h8" />
          <path d="M8 11h8" />
          <path d="M8 15h4" />
        </svg>
      );
    case "bar_chart":
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="12" x2="12" y1="20" y2="10" />
          <line x1="18" x2="18" y1="20" y2="4" />
          <line x1="6" x2="6" y1="20" y2="16" />
        </svg>
      );
    default:
      return (
        <svg className={cls} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
        </svg>
      );
  }
}

function isActive(pathname, item) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

// Desktop app with offline auto login (desktop/seip.desktop.json → autoLogin): no logout button.
const HIDE_LOGOUT = process.env.NEXT_PUBLIC_DESKTOP_AUTO_LOGIN === "true";

function SidebarContent({ user, pathname, logoutAction, onNavigate, inDrawer = false }) {
  const sections = DASHBOARD_NAV.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.roles || item.roles.includes(user?.role)),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="flex h-full flex-col justify-between gap-6">
      <div className="flex flex-col gap-6">
        {!inDrawer && (
          <div className="flex items-center justify-between gap-2 px-1">
            <Link
              href="/dashboard"
              onClick={onNavigate}
              className="flex items-center gap-2.5 text-sm font-semibold text-fg hover:opacity-90"
            >
              <span className="inline-flex size-7 items-center justify-center rounded-ui bg-primary text-xs font-bold text-primary-fg">
                {(user?.name || user?.email || "P").charAt(0).toUpperCase()}
              </span>
              <span>Panel</span>
            </Link>
            <ThemeToggle />
          </div>
        )}

        {sections.map((section) => (
          <nav key={section.title} aria-label={section.title} className="flex flex-col gap-1">
            <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted">
              {section.title}
            </div>
            {section.items.map((item) => {
              const active = isActive(pathname, item);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={onNavigate}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex items-center gap-2.5 rounded-ui px-2.5 py-2 text-sm transition-colors",
                    active
                      ? "bg-primary text-primary-fg font-medium shadow-xs"
                      : "text-muted hover:bg-surface-2 hover:text-fg"
                  )}
                >
                  <NavIcon name={item.icon} />
                  <span className="truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        ))}
      </div>

      <div className="flex flex-col gap-3 border-t border-border pt-4">
        <div className="flex flex-col gap-1 px-1">
          {user?.name && <div className="truncate text-sm font-medium text-fg">{user.name}</div>}
          <div className="truncate text-xs text-muted" title={user?.email}>
            {user?.email}
          </div>
          {user?.role && (
            <div className="pt-1">
              <Badge tone="neutral">{user.role}</Badge>
            </div>
          )}
        </div>
        {!HIDE_LOGOUT && (
          <form action={logoutAction}>
            <Button type="submit" variant="outline" size="sm" block>
              Cerrar sesión
            </Button>
          </form>
        )}
      </div>
    </div>
  );
}

export function DashboardShell({ user, logoutAction, children }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-h-dvh flex flex-col bg-surface-2/40 lg:flex-row">
      <header className="sticky top-0 z-30 flex items-center justify-between gap-2 border-b border-border bg-surface/95 px-4 py-3 backdrop-blur lg:hidden">
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="icon-sm" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="4" x2="20" y1="6" y2="6" />
              <line x1="4" x2="20" y1="12" y2="12" />
              <line x1="4" x2="20" y1="18" y2="18" />
            </svg>
          </Button>
          <Link href="/dashboard" className="text-sm font-semibold text-fg">
            Panel
          </Link>
        </div>
        <ThemeToggle />
      </header>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} side="left" title="Panel">
        <SidebarContent user={user} pathname={pathname} logoutAction={logoutAction} onNavigate={() => setMobileOpen(false)} inDrawer />
      </Drawer>

      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-border lg:bg-surface lg:p-4">
        <SidebarContent user={user} pathname={pathname} logoutAction={logoutAction} />
      </aside>

      <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
        <div className="mx-auto max-w-6xl space-y-6">{children}</div>
      </main>
    </div>
  );
}

export default DashboardShell;
