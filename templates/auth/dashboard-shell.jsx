"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge, Button, Drawer, ThemeToggle, cn } from "{{UI_IMPORT}}";

/**
 * Menú lateral del panel. Para agregar un item, suma un objeto a la sección que quieras
 * (o crea una sección nueva):
 *   { href: "/dashboard/orders", label: "Pedidos", icon: "list" }
 * `exact: true` marca el link activo solo en esa ruta exacta; `roles` lo muestra solo a esos roles.
 * Iconos disponibles: ver ICONS más abajo (puedes agregar los tuyos como paths SVG de 24x24).
 */
export const DASHBOARD_NAV = [
  {
    title: "General",
    items: [
      { href: "/dashboard", label: "Inicio", icon: "home", exact: true },
      { href: "/dashboard/profile", label: "Mi perfil", icon: "user" },
    ],
  },
  {
    title: "Administración",
    items: [{ href: "/admin", label: "Panel Admin", icon: "shield", roles: ["superadmin", "admin", "viewer"] }],
  },
];

const ICONS = {
  home: "M3 11.5 12 4l9 7.5M5.5 10v9.5h13V10",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0",
  shield: "M12 3 5 6v5c0 4.5 3 8.5 7 10 4-1.5 7-5.5 7-10V6l-7-3Z",
  list: "M4 6h16M4 12h16M4 18h10",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Zm7.4-3a7.4 7.4 0 0 0-.1-1.3l2-1.5-2-3.4-2.3.9a7.6 7.6 0 0 0-2.3-1.3L14.4 3h-4l-.4 2.4a7.6 7.6 0 0 0-2.2 1.3l-2.4-.9-2 3.4 2 1.5a7.4 7.4 0 0 0 0 2.6l-2 1.5 2 3.4 2.4-.9c.6.6 1.4 1 2.2 1.3l.4 2.4h4l.4-2.4c.8-.3 1.6-.7 2.3-1.3l2.3.9 2-3.4-2-1.5c.1-.4.1-.9.1-1.3Z",
  chart: "M3 13h4l3-8 4 14 3-6h4",
};

function NavIcon({ name }) {
  const d = ICONS[name];
  if (!d) return <span style={{ width: 16 }} aria-hidden="true" />;
  return (
    <svg width="16" height="16" className="flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

function isActive(pathname, item) {
  if (item.exact) return pathname === item.href;
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}

function SidebarContent({ user, pathname, logoutAction, onNavigate }) {
  const sections = DASHBOARD_NAV.map((section) => ({
    ...section,
    items: section.items.filter((item) => !item.roles || item.roles.includes(user?.role)),
  })).filter((section) => section.items.length > 0);

  return (
    <div className="d-flex flex-column justify-content-between h-100 gap-4">
      <div className="d-flex flex-column gap-4">
        <div className="d-flex align-items-center justify-content-between gap-2 px-1">
          <Link
            href="/dashboard"
            onClick={onNavigate}
            className="d-flex align-items-center gap-2 text-decoration-none fw-semibold text-reset"
          >
            <span
              className="d-inline-flex align-items-center justify-content-center rounded bg-primary text-white fw-bold small"
              style={{ width: "28px", height: "28px" }}
            >
              {(user?.name || user?.email || "P").charAt(0).toUpperCase()}
            </span>
            <span>Panel</span>
          </Link>
          <ThemeToggle />
        </div>

        {sections.map((section) => (
          <nav key={section.title} aria-label={section.title} className="d-flex flex-column gap-1">
            <div className="px-2 pb-1 text-uppercase fw-semibold text-body-secondary" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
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
                  className={cn("seip-nav-link", active && "active")}
                >
                  <NavIcon name={item.icon} />
                  <span className="text-truncate">{item.label}</span>
                </Link>
              );
            })}
          </nav>
        ))}
      </div>

      <div className="d-flex flex-column gap-3 border-top pt-3">
        <div className="px-1 d-flex flex-column gap-1">
          {user?.name && <div className="text-truncate small fw-semibold">{user.name}</div>}
          <div className="text-truncate small text-body-secondary" title={user?.email}>
            {user?.email}
          </div>
          {user?.role && (
            <div>
              <Badge tone="neutral">{user.role}</Badge>
            </div>
          )}
        </div>
        <form action={logoutAction} className="m-0">
          <Button type="submit" variant="outline" size="sm" block>
            Cerrar sesión
          </Button>
        </form>
      </div>
    </div>
  );
}

export function DashboardShell({ user, logoutAction, children }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-vh-100 d-lg-flex">
      {/* Desktop sidebar */}
      <aside className="seip-admin-sidebar d-none d-lg-flex flex-column flex-shrink-0 p-3">
        <SidebarContent user={user} pathname={pathname} logoutAction={logoutAction} />
      </aside>

      {/* Mobile topbar */}
      <header className="navbar mdl-appbar seip-appbar-accent sticky-top d-lg-none px-3">
        <Button variant="flat" size="sm" className="text-white" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          <span>Menú</span>
        </Button>
        <span className="navbar-brand mb-0 fs-6">Panel</span>
        <ThemeToggle className="text-white" />
      </header>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} side="left" title="Panel">
        <SidebarContent user={user} pathname={pathname} logoutAction={logoutAction} onNavigate={() => setMobileOpen(false)} />
      </Drawer>

      <main className="flex-grow-1 p-3 p-sm-4 p-lg-5" style={{ minWidth: 0 }}>
        <div className="mx-auto d-flex flex-column gap-4" style={{ maxWidth: "68rem" }}>
          {children}
        </div>
      </main>
    </div>
  );
}

export default DashboardShell;
