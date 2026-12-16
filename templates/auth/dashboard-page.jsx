import { Suspense } from "react";
import Link from "next/link";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Badge, Card, CardBody, CardFooter, buttonClasses } from "{{UI_IMPORT}}";
import User from "{{MODELS_IMPORT}}/user";

const AUTH_COOKIE_KEY = "auth";
const AUTH_SCOPE = "user";

// Request data (cookies/params) is read inside <Suspense>: compatible with and without
// `cacheComponents` (Next.js 16+), no `export const dynamic` needed.
export default function DashboardPage() {
  return (
    <Suspense fallback={<div className="py-5 text-center small text-body-secondary">Cargando…</div>}>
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
    <div className="d-flex flex-column gap-4">
      <div>
        <h1 className="h4 mb-1 fw-semibold">Hola, {displayName}</h1>
        <p className="mb-0 small text-body-secondary">Bienvenido a tu panel principal</p>
      </div>

      <div className="row g-4">
        <div className="col-12 col-md-6 col-lg-4">
          <Card interactive className="h-100 d-flex flex-column">
            <CardBody className="flex-grow-1 d-flex flex-column gap-2 p-4">
              <div className="text-primary mb-1" aria-hidden="true">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
                </svg>
              </div>
              <h2 className="h5 fw-normal mb-1 text-body-emphasis">Mi cuenta</h2>
              <p className="mb-2 small text-body-secondary font-monospace">{dbUser?.email || sessionUser.email}</p>
              <div className="d-flex flex-wrap gap-2">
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
        </div>

        <div className="col-12 col-md-6 col-lg-4">
          <Card interactive className="h-100 d-flex flex-column">
            <CardBody className="flex-grow-1 d-flex flex-column gap-2 p-4">
              <div className="text-primary mb-1" aria-hidden="true">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z" />
                </svg>
              </div>
              <h2 className="h5 fw-normal mb-1 text-body-emphasis">Seguridad (2FA)</h2>
              <p className="mb-2 small text-body-secondary">Autenticación en dos pasos con código TOTP y códigos de recuperación.</p>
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
        </div>

        {isAdmin && (
          <div className="col-12 col-md-6 col-lg-4">
            <Card interactive className="h-100 d-flex flex-column">
              <CardBody className="flex-grow-1 d-flex flex-column gap-2 p-4">
                <div className="text-primary mb-1" aria-hidden="true">
                  <svg width="32" height="32" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M3 13h8V3H3v10zm0 8h8v-6H3v6zm10 0h8V11h-8v10zm0-18v6h8V3h-8z" />
                  </svg>
                </div>
                <h2 className="h5 fw-normal mb-1 text-body-emphasis">Panel Admin</h2>
                <p className="mb-0 small text-body-secondary">Métricas del servidor, purga de caché, logs y modelos en solo lectura.</p>
              </CardBody>
              <CardFooter>
                <Link href="/admin" className={buttonClasses({ variant: "link", size: "sm" })}>
                  Abrir
                </Link>
              </CardFooter>
            </Card>
          </div>
        )}
      </div>
    </div>
  );
}
