import { Suspense } from "react";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import DashboardShell from "./dashboard-shell";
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
    <Suspense fallback={<div className="min-h-dvh bg-surface" />}>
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

  return (
    <DashboardShell
      user={{ name: sessionUser.name || "", email: sessionUser.email || "", role: sessionUser.role || "user" }}
      logoutAction={logoutAction}
    >
      {children}
    </DashboardShell>
  );
}
