import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Badge, Card, CardBody, CardFooter, Skeleton, buttonClasses } from "{{UI_IMPORT}}";
import User from "{{MODELS_IMPORT}}/user";

const AUTH_COOKIE_KEY = "auth";
const AUTH_SCOPE = "user";

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function DashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-4 py-2">
          <Skeleton className="h-10 w-56" />
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Skeleton className="h-44" />
            <Skeleton className="h-44" />
          </div>
        </div>
      }
    >
      <DashboardContent />
    </Suspense>
  );
}

async function DashboardContent() {
  const cookieStore = await cookies();
  const sessionUser = await Auth.requireAuth(cookieStore, {
    cookieKey: AUTH_COOKIE_KEY,
    scope: AUTH_SCOPE,
    redirectTo: "/auth/login",
  });

  const dbUser = sessionUser?.id ? await User.find({ id: sessionUser.id }) : null;
  const displayName = dbUser?.name || sessionUser.name || sessionUser.email || "Usuario";
  const otpEnabled = Boolean(dbUser?.otp_enabled);
  const isAdmin = Auth.hasRole(sessionUser, ["superadmin", "admin", "viewer"]);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-fg">Hola, {displayName}</h1>
        <p className="text-sm text-muted">Bienvenido a tu panel principal</p>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        <Card interactive className="flex flex-col">
          <CardBody className="flex-1 space-y-3">
            <div className="inline-flex size-9 items-center justify-center rounded-ui bg-primary/10 text-primary" aria-hidden="true">
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="8" r="4" />
                <path d="M20 21a8 8 0 0 0-16 0" />
              </svg>
            </div>
            <div>
              <h2 className="text-base font-semibold text-fg">Mi cuenta</h2>
              <p className="mt-1 font-mono text-xs text-muted">{dbUser?.email || sessionUser.email}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Badge tone="primary">{sessionUser.role || "user"}</Badge>
              {sessionUser.provider && <Badge tone="info">{sessionUser.provider}</Badge>}
            </div>
          </CardBody>
          <CardFooter>
            <Link href="/dashboard/profile" className={buttonClasses({ variant: "link", size: "sm" })}>
              Abrir perfil
            </Link>
          </CardFooter>
        </Card>

        <Card interactive className="flex flex-col">
          <CardBody className="flex-1 space-y-3">
            <div className="inline-flex size-9 items-center justify-center rounded-ui bg-primary/10 text-primary" aria-hidden="true">
              <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
              </svg>
            </div>
            <div>
              <h2 className="text-base font-semibold text-fg">Seguridad (2FA)</h2>
              <p className="mt-1 text-sm text-muted">Autenticación en dos pasos con código TOTP y códigos de recuperación.</p>
            </div>
            <div>
              <Badge tone={otpEnabled ? "success" : "warning"} dot>
                {otpEnabled ? "2FA Activo" : "2FA Desactivado"}
              </Badge>
            </div>
          </CardBody>
          <CardFooter>
            <Link href="/dashboard/profile" className={buttonClasses({ variant: "link", size: "sm" })}>
              {otpEnabled ? "Gestionar 2FA" : "Activar 2FA"}
            </Link>
          </CardFooter>
        </Card>

        {isAdmin && (
          <Card interactive className="flex flex-col">
            <CardBody className="flex-1 space-y-3">
              <div className="inline-flex size-9 items-center justify-center rounded-ui bg-primary/10 text-primary" aria-hidden="true">
                <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                  <rect width="7" height="9" x="3" y="3" rx="1" />
                  <rect width="7" height="5" x="14" y="3" rx="1" />
                  <rect width="7" height="9" x="14" y="12" rx="1" />
                  <rect width="7" height="5" x="3" y="16" rx="1" />
                </svg>
              </div>
              <div>
                <h2 className="text-base font-semibold text-fg">Panel Admin</h2>
                <p className="mt-1 text-sm text-muted">Métricas del servidor, purga de caché, logs y modelos en solo lectura.</p>
              </div>
            </CardBody>
            <CardFooter>
              <Link href="/admin" className={buttonClasses({ variant: "link", size: "sm" })}>
                Abrir
              </Link>
            </CardFooter>
          </Card>
        )}
      </div>
    </div>
  );
}
