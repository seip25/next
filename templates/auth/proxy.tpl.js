import { NextResponse } from "next/server";
import { Auth } from "@seip/nextjs/auth";

// /admin y /dashboard son sesiones separadas: cookie y scope distintos (ver admin.config.js y src/actions/auth).
const ADMIN_SESSION = { cookieKey: "admin_auth", scope: "admin" };
const USER_SESSION = { cookieKey: "auth", scope: "user" };

export async function proxy(request) {
  const pathname = request?.nextUrl?.pathname || "/";

  if (pathname === "/admin/login" || pathname.startsWith("/admin/login/")) {
    return NextResponse.next();
  }

  if (pathname.startsWith("/admin") || pathname.startsWith("/api/admin")) {
    const adminGuarded = await Auth.handleProxy(request, {
      roleRoutes: {
        "/admin": ["superadmin", "admin", "viewer"],
        "/api/admin": ["superadmin", "admin", "viewer"],
      },
      redirectToLogin: "/admin/login",
      redirectToDashboard: "/admin",
      redirectToForbidden: "/admin/login",
      ...ADMIN_SESSION,
    });
    if (adminGuarded) return adminGuarded;
    return NextResponse.next();
  }

  const guarded = await Auth.handleProxy(request, {
    protectedRoutes: ["/dashboard"],
    guestOnlyRoutes: ["/auth/login", "/auth/register", "/auth/forgot-password"],
    redirectToLogin: "/auth/login",
    redirectToDashboard: "/dashboard",
    redirectToForbidden: "/dashboard",
    ...USER_SESSION,
  });

  if (guarded) return guarded;
  return NextResponse.next();
}

export const config = {
  matcher: [
    "/dashboard/:path*",
    "/admin/:path*",
    "/api/admin/:path*",
    "/auth/login",
    "/auth/register",
    "/auth/forgot-password",
  ],
};
