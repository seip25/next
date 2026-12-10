"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardBody, CardHeader, Input, errorFor } from "{{UI_IMPORT}}";
import { forgotPasswordAction } from "{{AUTH_ACTIONS_IMPORT}}";

export default function ForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(forgotPasswordAction, null);
  const [email, setEmail] = useState("");

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2/40 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader
          title="Recuperar contraseña"
          description="Te enviaremos un enlace temporal para restablecer tu acceso"
        />
        <CardBody className="space-y-4">
          {state?.success && state?.message && (
            <Alert tone="success">
              {state.message} En desarrollo sin SMTP configurado, revisa la consola del servidor para ver el enlace.
            </Alert>
          )}
          {state?.error && state?.message && (
            <Alert tone="danger">{state.message}</Alert>
          )}

          <form action={formAction} className="space-y-4">
            <Input
              name="email"
              type="email"
              label="Correo electrónico"
              placeholder="usuario@ejemplo.com"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              error={errorFor(state?.errors, "email")}
              required
            />

            <Button type="submit" block loading={pending}>
              Enviar enlace de recuperación
            </Button>
          </form>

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
