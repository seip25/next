"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardBody, CardFooter, CardHeader, CardTitle, CardDescription, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { forgotPasswordAction } from "{{AUTH_ACTIONS_IMPORT}}";

function LockResetIcon() {
  return (
    <div className="inline-flex size-10 items-center justify-center rounded-ui bg-primary/10 text-primary">
      <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
        <path d="M7 11V7a5 5 0 0 1 10 0v4" />
      </svg>
    </div>
  );
}

export default function ForgotPasswordPage() {
  const [state, formAction, pending] = useActionState(forgotPasswordAction, null);
  const [email, setEmail] = useState("");

  return (
    <Card className="w-full shadow-sm">
      <CardHeader className="space-y-3">
        <LockResetIcon />
        <div>
          <CardTitle className="text-xl">Recuperar contraseña</CardTitle>
          <CardDescription>Te enviaremos un enlace para restablecer tu acceso.</CardDescription>
        </div>
      </CardHeader>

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
            label="Email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            error={errorFor(state?.errors, "email")}
            required
          />

          <div className="flex justify-end pt-2">
            <Button type="submit" loading={pending}>
              Enviar enlace
            </Button>
          </div>
        </form>
      </CardBody>

      <CardFooter>
        <Link href="/auth/login" className={buttonClasses({ variant: "link", size: "sm" })}>
          Volver a iniciar sesión
        </Link>
      </CardFooter>
    </Card>
  );
}
