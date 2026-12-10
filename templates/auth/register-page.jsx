"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardBody, CardHeader, Input, errorFor } from "{{UI_IMPORT}}";
import { registerAction } from "{{AUTH_ACTIONS_IMPORT}}";

export default function RegisterPage() {
  const [state, formAction, pending] = useActionState(registerAction, null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2/40 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader
          title="Crear cuenta"
          description="Regístrate para acceder a tu panel personal"
        />
        <CardBody className="space-y-4">
          <form action={formAction} className="space-y-4">
            {state?.error && state?.message && (
              <Alert tone="danger">{state.message}</Alert>
            )}

            <Input
              name="name"
              type="text"
              label="Nombre completo"
              placeholder="Ana García"
              autoComplete="name"
              value={name || state?.values?.name || ""}
              onChange={(e) => setName(e.target.value)}
              error={errorFor(state?.errors, "name")}
              required
            />

            <Input
              name="email"
              type="email"
              label="Correo electrónico"
              placeholder="usuario@ejemplo.com"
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
              placeholder="Mínimo 8 caracteres"
              autoComplete="new-password"
              error={errorFor(state?.errors, "password")}
              required
            />

            <Button type="submit" block loading={pending}>
              Crear cuenta
            </Button>
          </form>

          <p className="text-center text-xs text-muted">
            ¿Ya tienes una cuenta?{" "}
            <Link href="/login" className="font-medium text-primary hover:underline">
              Inicia sesión
            </Link>
          </p>
        </CardBody>
      </Card>
    </div>
  );
}
