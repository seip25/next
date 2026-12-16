"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardFooter, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { resetPasswordAction } from "{{AUTH_ACTIONS_IMPORT}}";

function KeyIcon() {
  return <span className="material-icons" style={{ fontSize: 40 }} aria-hidden="true">vpn_key</span>;
}

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") || "";
  const [token, setToken] = useState(initialToken);
  const [state, formAction, pending] = useActionState(resetPasswordAction, null);

  useEffect(() => {
    if (initialToken) setToken(initialToken);
  }, [initialToken]);

  return (
    <Card className="w-100 mdl-shadow-8dp">
      <div className="card-header text-white py-4 px-4 border-0" style={{ background: "var(--mdl-primary)" }}>
        <KeyIcon />
        <h1 className="h4 fw-normal mb-0 mt-2">Restablecer contraseña</h1>
      </div>

      <CardBody className="p-4">
        {state?.success && state?.message ? (
          <Alert tone="success">{state.message}</Alert>
        ) : (
          <form action={formAction}>
            {state?.error && state?.message && (
              <Alert tone="danger" className="mb-3">{state.message}</Alert>
            )}

            {initialToken ? (
              <input type="hidden" name="token" value={token} />
            ) : (
              <Input
                material
                name="token"
                type="text"
                label="Token de recuperación"
                value={token}
                onChange={(e) => setToken(e.target.value)}
                error={errorFor(state?.errors, "token")}
                required
              />
            )}

            <Input
              material
              name="password"
              type="password"
              label="Nueva contraseña"
              hint="Mínimo 8 caracteres"
              autoComplete="new-password"
              error={errorFor(state?.errors, "password")}
              required
            />

            <div className="d-flex justify-content-end mt-4">
              <Button type="submit" loading={pending}>
                Guardar contraseña
              </Button>
            </div>
          </form>
        )}
      </CardBody>

      <CardFooter className="px-3">
        <Link href="/auth/login" className={buttonClasses({ variant: "link", size: "sm" })}>
          Ir a iniciar sesión
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="text-center py-5 small text-body-secondary">Cargando…</div>}>
      <ResetPasswordInner />
    </Suspense>
  );
}
