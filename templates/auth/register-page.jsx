"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardBody, CardFooter, CardHeader, CardTitle, CardDescription, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { registerAction } from "{{AUTH_ACTIONS_IMPORT}}";

function PersonAddIcon() {
  return (
    <div className="inline-flex size-10 items-center justify-center rounded-ui bg-primary/10 text-primary">
      <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <line x1="19" x2="19" y1="8" y2="14" />
        <line x1="22" x2="16" y1="11" y2="11" />
      </svg>
    </div>
  );
}

export default function RegisterPage() {
  const [state, formAction, pending] = useActionState(registerAction, null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  return (
    <Card className="w-full shadow-sm">
      <CardHeader className="space-y-3">
        <PersonAddIcon />
        <div>
          <CardTitle className="text-xl">Crear cuenta</CardTitle>
          <CardDescription>Completa tus datos para registrarte.</CardDescription>
        </div>
      </CardHeader>

      <CardBody>
        <form action={formAction} className="space-y-4">
          {state?.error && state?.message && (
            <Alert tone="danger">{state.message}</Alert>
          )}

          <Input
            name="name"
            type="text"
            label="Nombre completo"
            autoComplete="name"
            value={name || state?.values?.name || ""}
            onChange={(e) => setName(e.target.value)}
            error={errorFor(state?.errors, "name")}
            required
          />

          <Input
            name="email"
            type="email"
            label="Email"
            autoComplete="email"
            value={email || state?.values?.email || ""}
            onChange={(e) => setEmail(e.target.value)}
            error={errorFor(state?.errors, "email")}
            required
          />

          <Input
            name="password"
            type="password"
            label="Contraseña"
            hint="Mínimo 8 caracteres"
            autoComplete="new-password"
            error={errorFor(state?.errors, "password")}
            required
          />

          <div className="flex justify-end pt-2">
            <Button type="submit" loading={pending}>
              Crear cuenta
            </Button>
          </div>
        </form>
      </CardBody>

      <CardFooter className="flex items-center justify-between">
        <span className="text-sm text-muted">¿Ya tienes cuenta?</span>
        <Link href="/auth/login" className={buttonClasses({ variant: "tonal", size: "sm" })}>
          Iniciar sesión
        </Link>
      </CardFooter>
    </Card>
  );
}
