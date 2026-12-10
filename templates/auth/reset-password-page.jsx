"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardHeader, Input, errorFor } from "{{UI_IMPORT}}";
import { resetPasswordAction } from "{{AUTH_ACTIONS_IMPORT}}";

function ResetPasswordInner() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") || "";
  const [token, setToken] = useState(initialToken);
  const [state, formAction, pending] = useActionState(resetPasswordAction, null);

  useEffect(() => {
    if (initialToken) setToken(initialToken);
  }, [initialToken]);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2/40 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader
          title="Restablecer contraseña"
          description="Elige una nueva contraseña segura para tu cuenta"
        />
        <CardBody className="space-y-4">
          {state?.success && state?.message ? (
            <div className="space-y-4">
              <Alert tone="success">{state.message}</Alert>
              <Link href="/login" className="block">
                <Button block>Ir a iniciar sesión</Button>
              </Link>
            </div>
          ) : (
            <form action={formAction} className="space-y-4">
              {state?.error && state?.message && (
                <Alert tone="danger">{state.message}</Alert>
              )}

              {initialToken ? (
                <input type="hidden" name="token" value={token} />
              ) : (
                <Input
                  name="token"
                  type="text"
                  label="Token de recuperación"
                  placeholder="Pega aquí el token recibido"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  error={errorFor(state?.errors, "token")}
                  required
                />
              )}

              <Input
                name="password"
                type="password"
                label="Nueva contraseña"
                placeholder="Mínimo 8 caracteres"
                autoComplete="new-password"
                error={errorFor(state?.errors, "password")}
                required
              />

              <Button type="submit" block loading={pending}>
                Guardar nueva contraseña
              </Button>
            </form>
          )}

          <p className="text-center text-xs text-muted">
            <Link href="/login" className="font-medium text-primary hover:underline">
              Volver al inicio de sesión
            </Link>
          </p>
        </CardBody>
      </Card>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-surface-2/40" />}>
      <ResetPasswordInner />
    </Suspense>
  );
}
