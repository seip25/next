"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardHeader, Input, errorFor } from "{{UI_IMPORT}}";
import { loginAction, verifyLoginOtpAction } from "{{AUTH_ACTIONS_IMPORT}}";

function LoginFormInner() {
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("from") || "/dashboard";

  const [loginState, loginFormAction, loginPending] = useActionState(loginAction, null);
  const [otpState, otpFormAction, otpPending] = useActionState(verifyLoginOtpAction, null);

  const [email, setEmail] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [challengeEmail, setChallengeEmail] = useState("");

  useEffect(() => {
    if (loginState?.values?.email) {
      setEmail(loginState.values.email);
    }
    if (loginState?.success && loginState?.requiresOtp && loginState?.challengeToken) {
      setChallengeToken(loginState.challengeToken);
      setChallengeEmail(loginState.email || "");
    }
  }, [loginState]);

  useEffect(() => {
    if (otpState?.code === "CHALLENGE_EXPIRED") {
      setChallengeToken("");
    }
  }, [otpState]);

  const inOtpStep = Boolean(challengeToken);

  return (
    <div className="flex min-h-dvh items-center justify-center bg-surface-2/40 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader
          title={inOtpStep ? "Verificación en dos pasos" : "Iniciar sesión"}
          description={
            inOtpStep
              ? `Ingresa tu código de 6 dígitos o código de recuperación para ${challengeEmail}`
              : "Accede a tu cuenta"
          }
        />
        <CardBody className="space-y-4">
          {!inOtpStep ? (
            <form key="login-form" action={loginFormAction} className="space-y-4">
              <input type="hidden" name="next" value={nextUrl} />

              {loginState?.error && loginState?.message && (
                <Alert tone="danger">{loginState.message}</Alert>
              )}

              <Input
                name="email"
                type="email"
                label="Correo electrónico"
                placeholder="usuario@ejemplo.com"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                error={errorFor(loginState?.errors, "email")}
                required
              />

              <Input
                name="password"
                type="password"
                label="Contraseña"
                placeholder="••••••••"
                autoComplete="current-password"
                error={errorFor(loginState?.errors, "password")}
                required
              />

              <div className="flex items-center justify-between text-xs">
                <Link href="/forgot-password" className="font-medium text-primary hover:underline">
                  ¿Olvidaste tu contraseña?
                </Link>
                <Link href="/register" className="text-muted hover:text-fg hover:underline">
                  Crear cuenta
                </Link>
              </div>

              <Button type="submit" block loading={loginPending}>
                Entrar
              </Button>
            </form>
          ) : (
            <form key="otp-form" action={otpFormAction} className="space-y-4">
              <input type="hidden" name="challengeToken" value={challengeToken} />

              {otpState?.error && otpState?.message && (
                <Alert tone="danger">{otpState.message}</Alert>
              )}

              <Input
                name="code"
                type="text"
                label="Código 2FA o de recuperación"
                placeholder="123456"
                autoComplete="one-time-code"
                error={errorFor(otpState?.errors, "code")}
                required
              />

              <div className="flex items-center justify-between gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setChallengeToken("")}
                >
                  Volver
                </Button>
                <Button type="submit" loading={otpPending}>
                  Verificar código
                </Button>
              </div>
            </form>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-surface-2/40" />}>
      <LoginFormInner />
    </Suspense>
  );
}
