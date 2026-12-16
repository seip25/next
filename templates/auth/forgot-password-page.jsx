"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardBody, CardFooter, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { forgotPasswordAction } from "{{AUTH_ACTIONS_IMPORT}}";

function LockResetIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M18 8h-1V6c0-2.76-2.24-5-5-5S7 3.24 7 6v2H6c-1.1 0-2 .9-2 2v10c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V10c0-1.1-.9-2-2-2zm-6 9c-1.1 0-2-.9-2-2s.9-2 2-2 2 .9 2 2-.9 2-2 2zm3.1-9H8.9V6c0-1.71 1.39-3.1 3.1-3.1 1.71 0 3.1 1.39 3.1 3.1v2z" />
    </svg>
  );
}

export default function ForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(forgotPasswordAction, null);
  const [email, setEmail] = useState("");

  return (
    <Card className="w-100 mdl-shadow-8dp">
      <div className="card-header text-white py-4 px-4 border-0" style={{ background: "var(--mdl-primary)" }}>
        <LockResetIcon />
        <h1 className="h4 fw-normal mb-0 mt-2">Recuperar contraseña</h1>
      </div>

      <CardBody className="p-4">
        {state?.success && state?.message && (
          <Alert tone="success" className="mb-3">
            {state.message} En desarrollo sin SMTP configurado, revisa la consola del servidor para ver el enlace.
          </Alert>
        )}
        {state?.error && state?.message && (
          <Alert tone="danger" className="mb-3">{state.message}</Alert>
        )}

        <form action={formAction}>
          <Input
            material
            name="email"
            type="email"
            label="Email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errorFor(state?.errors, "email")}
            required
          />

          <div className="d-flex justify-content-end mt-4">
            <Button type="submit" loading={pending}>
              Enviar enlace
            </Button>
          </div>
        </form>
      </CardBody>

      <CardFooter className="px-3">
        <Link href="/auth/login" className={buttonClasses({ variant: "link", size: "sm" })}>
          Volver a iniciar sesión
        </Link>
      </CardFooter>
    </Card>
  );
}
