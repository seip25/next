"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { Alert, Button, Card, CardBody, CardFooter, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { registerAction } from "{{AUTH_ACTIONS_IMPORT}}";

function PersonAddIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M15 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm-9-2V7H4v3H1v2h3v3h2v-3h3v-2H6zm9 4c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
    </svg>
  );
}

export default function RegisterPage() {
  const [state, formAction, pending] = useActionState(registerAction, null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");

  return (
    <Card className="w-100 mdl-shadow-8dp">
      <div className="card-header text-white py-4 px-4 border-0" style={{ background: "var(--mdl-primary)" }}>
        <PersonAddIcon />
        <h1 className="h4 fw-normal mb-0 mt-2">Crear cuenta</h1>
      </div>

      <CardBody className="p-4">
        <form action={formAction}>
          {state?.error && state?.message && (
            <Alert tone="danger" className="mb-3">{state.message}</Alert>
          )}

          <Input
            material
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
            material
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
            material
            name="password"
            type="password"
            label="Contraseña"
            hint="Mínimo 8 caracteres"
            autoComplete="new-password"
            error={errorFor(state?.errors, "password")}
            required
          />

          <div className="d-flex justify-content-end mt-4">
            <Button type="submit" loading={pending}>
              Crear cuenta
            </Button>
          </div>
        </form>
      </CardBody>

      <CardFooter className="justify-content-between px-3">
        <span className="small text-body-secondary ps-2">¿Ya tienes cuenta?</span>
        <Link href="/auth/login" className={buttonClasses({ variant: "tonal", size: "sm" })}>
          Iniciar sesión
        </Link>
      </CardFooter>
    </Card>
  );
}
