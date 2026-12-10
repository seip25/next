import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import AdminShell from "./admin-shell";
import { ADMIN_COOKIE_KEY, ADMIN_ROLES, adminRegistry } from "./admin.config";
import { adminLogoutAction } from "./actions";

export const metadata = {
  title: "Panel Admin",
  robots: { index: false, follow: false },
};

export default async function AdminLayout({ children }) {
  const cookieStore = await cookies();
  const user = await Auth.user(cookieStore, ADMIN_COOKIE_KEY);
  const isAdmin = Boolean(user && Auth.hasRole(user, ADMIN_ROLES));

  if (!isAdmin) {
    return <div className="min-h-dvh bg-surface text-fg">{children}</div>;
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
