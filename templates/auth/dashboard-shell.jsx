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
 * `icon` es el nombre de un Material Icon (https://fonts.google.com/icons?icon.set=Material+Icons),
 * por ejemplo "home", "person", "receipt_long", "settings", "bar_chart".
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
  if (!name) return <span style={{ width: 20 }} aria-hidden="true" />;
  return <span className="material-icons flex-shrink-0" style={{ fontSize: 20 }} aria-hidden="true">{name}</span>;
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
    <div className="d-flex flex-column justify-content-between h-100 gap-4">
      <div className="d-flex flex-column gap-4">
        {!inDrawer && (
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
          </div>
        )}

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
        {!HIDE_LOGOUT && (
          <form action={logoutAction} className="m-0">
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

  // Barra azul fija arriba + sidebar persistente en escritorio (lg+) y drawer en móvil.
  return (
    <div className="min-vh-100 d-flex flex-column">
      <header className="navbar mdl-appbar seip-appbar-accent sticky-top px-3">
        <div className="d-flex align-items-center justify-content-between w-100 gap-2">
          <Button variant="flat" size="sm" className="text-white d-lg-none" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
            <span className="material-icons" style={{ fontSize: 20 }} aria-hidden="true">menu</span>
            <span>Menú</span>
          </Button>
          <Link href="/dashboard" className="navbar-brand mb-0 fs-6 text-decoration-none">
            Panel
          </Link>
          <ThemeToggle className="text-white" />
        </div>
      </header>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} side="left" title="Panel">
        <SidebarContent user={user} pathname={pathname} logoutAction={logoutAction} onNavigate={() => setMobileOpen(false)} inDrawer />
      </Drawer>

      <div className="d-lg-flex flex-grow-1">
        <aside
          className="seip-admin-sidebar d-none d-lg-flex flex-column flex-shrink-0 p-3"
          style={{ top: "56px", height: "calc(100dvh - 56px)", minHeight: "calc(100dvh - 56px)" }}
        >
          <SidebarContent user={user} pathname={pathname} logoutAction={logoutAction} />
        </aside>

        <main className="flex-grow-1 p-3 p-sm-4 p-lg-5" style={{ minWidth: 0 }}>
          <div className="mx-auto d-flex flex-column gap-4" style={{ maxWidth: "68rem" }}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

export default DashboardShell;
