"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardFooter, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { resetPasswordAction } from "{{AUTH_ACTIONS_IMPORT}}";

function KeyIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12.65 10A5.99 5.99 0 0 0 7 6c-3.31 0-6 2.69-6 6s2.69 6 6 6a5.99 5.99 0 0 0 5.65-4H17v4h4v-4h2v-4H12.65zM7 14c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2z" />
    </svg>
  );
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
