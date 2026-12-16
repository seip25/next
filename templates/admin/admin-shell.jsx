"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Badge, Button, Drawer, ThemeToggle, cn } from "{{UI_IMPORT}}";

function SidebarContent({ user, menu, pathname, logoutAction, onNavigate }) {
  const isOverview = pathname === "/admin";
  const isLogs = pathname === "/admin/logs" || pathname.startsWith("/admin/logs/");

  return (
    <div className="d-flex flex-column justify-content-between h-100 gap-4">
      <div className="d-flex flex-column gap-4">
        <div className="d-flex align-items-center justify-content-between gap-2 px-1">
          <Link
            href="/admin"
            onClick={onNavigate}
            className="d-flex align-items-center gap-2 text-decoration-none fw-semibold text-reset"
          >
            <span
              className="d-inline-flex align-items-center justify-content-center rounded bg-primary text-white fw-bold small"
              style={{ width: "28px", height: "28px" }}
            >
              S
            </span>
            <span>Panel Admin</span>
          </Link>
          <ThemeToggle />
        </div>

        <nav aria-label="Navegación principal" className="d-flex flex-column gap-1">
          <div className="px-2 pb-1 text-uppercase fw-semibold text-body-secondary" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
            Sistema
          </div>
          <Link
            href="/admin"
            onClick={onNavigate}
            aria-current={isOverview ? "page" : undefined}
            className={cn("seip-nav-link", isOverview && "active")}
          >
            <svg width="16" height="16" className="flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3 13h4l3-8 4 14 3-6h4" />
            </svg>
            <span>Resumen y métricas</span>
          </Link>
          <Link
            href="/admin/logs"
            onClick={onNavigate}
            aria-current={isLogs ? "page" : undefined}
            className={cn("seip-nav-link", isLogs && "active")}
          >
            <svg width="16" height="16" className="flex-shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h10" />
            </svg>
            <span>Logs del sistema</span>
          </Link>
        </nav>

        <nav aria-label="Modelos" className="d-flex flex-column gap-1">
          <div className="px-2 pb-1 text-uppercase fw-semibold text-body-secondary" style={{ fontSize: "0.7rem", letterSpacing: "0.06em" }}>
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
                className={cn("seip-nav-link justify-content-between", active && "active")}
              >
                <span className="text-truncate">{item.label}</span>
                <span className="font-monospace small opacity-75">{item.table}</span>
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="d-flex flex-column gap-3 border-top pt-3">
        <div className="px-1 d-flex flex-column gap-1">
          <div className="text-truncate small fw-medium" title={user?.email}>
            {user?.email || "Admin"}
          </div>
          <div>
            <Badge tone={user?.role === "superadmin" ? "primary" : "neutral"}>{user?.role || "admin"}</Badge>
          </div>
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

export function AdminShell({ user, menu = [], logoutAction, children }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <div className="min-vh-100 d-lg-flex">
      {/* Desktop sidebar */}
      <aside className="seip-admin-sidebar d-none d-lg-flex flex-column flex-shrink-0 p-3">
        <SidebarContent user={user} menu={menu} pathname={pathname} logoutAction={logoutAction} />
      </aside>

      {/* Mobile topbar */}
      <header className="navbar mdl-appbar seip-appbar-accent sticky-top d-lg-none px-3">
        <Button variant="flat" size="sm" className="text-white" onClick={() => setMobileOpen(true)} aria-label="Abrir menú">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          <span>Menú</span>
        </Button>
        <span className="navbar-brand mb-0 fs-6">Panel Admin</span>
        <ThemeToggle className="text-white" />
      </header>

      <Drawer open={mobileOpen} onClose={() => setMobileOpen(false)} side="left" title="Panel Admin">
        <SidebarContent
          user={user}
          menu={menu}
          pathname={pathname}
          logoutAction={logoutAction}
          onNavigate={() => setMobileOpen(false)}
        />
      </Drawer>

      <main className="flex-grow-1 p-3 p-sm-4 p-lg-5" style={{ minWidth: 0 }}>
        <div className="mx-auto d-flex flex-column gap-4" style={{ maxWidth: "72rem" }}>
          {children}
        </div>
      </main>
    </div>
  );
}

export default AdminShell;
