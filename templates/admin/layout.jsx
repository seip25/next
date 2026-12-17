import { Suspense } from "react";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import AdminShell from "./admin-shell";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, ADMIN_SCOPE, adminRegistry } from "./admin.config";
import { adminLogoutAction } from "./actions";

export const metadata = {
  title: "Panel Admin",
  robots: { index: false, follow: false },
};

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function AdminLayout({ children }) {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-surface" />}>
      <AdminLayoutContent>{children}</AdminLayoutContent>
    </Suspense>
  );
}

async function AdminLayoutContent({ children }) {
  const cookieStore = await cookies();
  const user = await Auth.user(cookieStore, { cookieKey: ADMIN_COOKIE_KEY, scope: ADMIN_SCOPE });
  const isAdmin = Boolean(user && Auth.hasRole(user, ADMIN_ROLES));

  if (!isAdmin) {
    return <div className="min-h-dvh bg-surface">{children}</div>;
  }

  return (
    <AdminShell
      user={{ email: user.email || "", role: user.role || "admin" }}
      menu={adminRegistry.menu}
      logoutAction={adminLogoutAction}
    >
      {children}
    </AdminShell>
  );
}
