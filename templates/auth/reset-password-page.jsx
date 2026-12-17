"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardFooter, CardHeader, CardTitle, CardDescription, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { resetPasswordAction } from "{{AUTH_ACTIONS_IMPORT}}";

function KeyIcon() {
  return (
    <div className="inline-flex size-10 items-center justify-center rounded-ui bg-primary/10 text-primary">
      <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="7.5" cy="15.5" r="5.5" />
        <path d="m21 2-9.6 9.6" />
        <path d="m15.5 7.5 3 3L22 7l-3-3" />
      </svg>
    </div>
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
    <Card className="w-full shadow-sm">
      <CardHeader className="space-y-3">
        <KeyIcon />
        <div>
          <CardTitle className="text-xl">Restablecer contraseña</CardTitle>
          <CardDescription>Elige una nueva contraseña segura para tu cuenta.</CardDescription>
        </div>
      </CardHeader>

      <CardBody>
        {state?.success && state?.message ? (
          <Alert tone="success">{state.message}</Alert>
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
              hint="Mínimo 8 caracteres"
              autoComplete="new-password"
              error={errorFor(state?.errors, "password")}
              required
            />

            <div className="flex justify-end pt-2">
              <Button type="submit" loading={pending}>
                Guardar contraseña
              </Button>
            </div>
          </form>
        )}
      </CardBody>

      <CardFooter>
        <Link href="/auth/login" className={buttonClasses({ variant: "link", size: "sm" })}>
          Ir a iniciar sesión
        </Link>
      </CardFooter>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-muted">Cargando…</div>}>
      <ResetPasswordInner />
    </Suspense>
  );
}
