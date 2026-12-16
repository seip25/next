import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Button, ThemeToggle } from "{{UI_IMPORT}}";
import { logoutAction } from "{{AUTH_ACTIONS_IMPORT}}";

const AUTH_COOKIE_KEY = "auth";
const AUTH_SCOPE = "user";

export const metadata = {
  title: "Panel",
  robots: { index: false, follow: false },
};

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function DashboardLayout({ children }) {
  return (
    <Suspense fallback={<div className="min-vh-100" />}>
      <DashboardLayoutContent>{children}</DashboardLayoutContent>
    </Suspense>
  );
}

async function DashboardLayoutContent({ children }) {
  const cookieStore = await cookies();
  const sessionUser = await Auth.requireAuth(cookieStore, {
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
    redirectTo: "/auth/login",
  });

  const isAdmin = Auth.hasRole(sessionUser, ["superadmin", "admin", "viewer"]);

  return (
    <div className="min-vh-100 d-flex flex-column">
      <header className="navbar mdl-appbar seip-appbar-accent sticky-top px-3">
        <div className="container d-flex flex-wrap align-items-center justify-content-between gap-2" style={{ maxWidth: "68rem" }}>
          <Link href="/dashboard" className="navbar-brand mb-0 text-decoration-none">
            Panel
          </Link>
          <nav className="d-flex flex-wrap align-items-center gap-2 ms-auto">
            <Link href="/dashboard" className="nav-link">
              Inicio
            </Link>
            <Link href="/dashboard/profile" className="nav-link">
              Perfil
            </Link>
            {isAdmin && (
              <Link href="/admin" className="nav-link">
                Admin
              </Link>
            )}
            <ThemeToggle className="text-white" />
            <form action={logoutAction} className="m-0">
              <Button type="submit" variant="flat" size="xs" className="text-white">
                Salir
              </Button>
            </form>
          </nav>
        </div>
      </header>
      <main className="container py-4 flex-grow-1" style={{ maxWidth: "68rem" }}>
        {children}
      </main>
    </div>
  );
}
