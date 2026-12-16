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
    <Suspense fallback={<div className="d-flex flex-column gap-3 py-2"><div className="seip-skeleton" style={{ height: "3rem", width: "14rem" }} /><div className="seip-skeleton" style={{ height: "11rem" }} /></div>}>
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
                <span className="material-icons" style={{ fontSize: 32 }}>account_circle</span>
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
                <span className="material-icons" style={{ fontSize: 32 }}>security</span>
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
                  <span className="material-icons" style={{ fontSize: 32 }}>dashboard</span>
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
