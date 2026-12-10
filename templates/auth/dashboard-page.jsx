import Link from "next/link";
import { cookies } from "next/headers";
import { Auth } from "@seip/nextjs/auth";
import { Badge, Button, Card, CardBody, CardHeader } from "{{UI_IMPORT}}";
import User from "{{MODELS_IMPORT}}/user";
import { logoutAction } from "{{AUTH_ACTIONS_IMPORT}}";

const AUTH_COOKIE_KEY = "auth";

export const dynamic = "force-dynamic";

export default async function DashboardPage() {
  const cookieStore = await cookies();
  const sessionUser = await Auth.requireAuth(cookieStore, {
    cookieKey: AUTH_COOKIE_KEY,
    redirectTo: "/login",
  });

  const dbUser = sessionUser?.id ? await User.find({ id: sessionUser.id }) : null;
  const displayName = dbUser?.name || sessionUser.name || sessionUser.email || "Usuario";
  const otpEnabled = Boolean(dbUser?.otp_enabled);
  const isAdmin = Auth.hasRole(sessionUser, ["superadmin", "admin", "viewer"]);

  return (
    <div className="mx-auto max-w-4xl space-y-6 px-4 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Hola, {displayName}</h1>
          <p className="text-sm text-muted">Bienvenido a tu panel principal</p>
        </div>

        <div className="flex items-center gap-2">
          <Link href="/profile">
            <Button variant="outline" size="sm">Mi perfil</Button>
          </Link>
          {isAdmin && (
            <Link href="/admin">
              <Button variant="secondary" size="sm">Panel Admin</Button>
            </Link>
          )}
          <form action={logoutAction}>
            <Button type="submit" variant="ghost" size="sm">Cerrar sesión</Button>
          </form>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader title="Información de cuenta" description="Estado de tu sesión actual" />
          <CardBody className="space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted">Correo</span>
              <span className="font-mono text-xs text-fg">{dbUser?.email || sessionUser.email}</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted">Rol</span>
              <Badge tone="neutral">{sessionUser.role || "user"}</Badge>
            </div>
            {sessionUser.provider && (
              <div className="flex items-center justify-between">
                <span className="text-muted">Proveedor</span>
                <Badge tone="info">{sessionUser.provider}</Badge>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Seguridad (2FA)" description="Autenticación en dos pasos con TOTP" />
          <CardBody className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted">Estado actual</span>
              <Badge tone={otpEnabled ? "success" : "warning"} dot>
                {otpEnabled ? "2FA Activo" : "2FA Desactivado"}
              </Badge>
            </div>
            <Link href="/profile" className="block">
              <Button variant="outline" size="sm" block>
                {otpEnabled ? "Gestionar 2FA" : "Activar verificación 2FA"}
              </Button>
            </Link>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
