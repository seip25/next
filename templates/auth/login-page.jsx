"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardFooter, CardHeader, CardTitle, CardDescription, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { loginAction, verifyLoginOtpAction } from "{{AUTH_ACTIONS_IMPORT}}";

function AccountIcon() {
  return (
    <div className="inline-flex size-10 items-center justify-center rounded-ui bg-primary/10 text-primary">
      <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="8" r="4" />
        <path d="M20 21a8 8 0 0 0-16 0" />
      </svg>
    </div>
  );
}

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
    <Card className="w-full shadow-sm">
      <CardHeader className="space-y-3">
        <AccountIcon />
        <div>
          <CardTitle className="text-xl">
            {inOtpStep ? "Verificación en dos pasos" : "Iniciar sesión"}
          </CardTitle>
          <CardDescription>
            {inOtpStep
              ? `Ingresa el código para ${challengeEmail}`
              : "Ingresa tus credenciales para acceder a tu cuenta."}
          </CardDescription>
        </div>
      </CardHeader>

      <CardBody>
        {!inOtpStep ? (
          <form key="login-form" action={loginFormAction} className="space-y-4">
            <input type="hidden" name="next" value={nextUrl} />

            {loginState?.error && loginState?.message && (
              <Alert tone="danger">{loginState.message}</Alert>
            )}

            <Input
              name="email"
              type="email"
              label="Email"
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
              autoComplete="current-password"
              error={errorFor(loginState?.errors, "password")}
              required
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <Link
                href="/auth/forgot-password"
                className={buttonClasses({ variant: "link", size: "sm" })}
              >
                ¿Olvidaste tu contraseña?
              </Link>
              <Button type="submit" loading={loginPending}>
                Entrar
              </Button>
            </div>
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
              autoComplete="one-time-code"
              error={errorFor(otpState?.errors, "code")}
              required
            />

            <div className="flex items-center justify-between gap-2 pt-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setChallengeToken("")}
              >
                Volver
              </Button>
              <Button type="submit" loading={otpPending}>
                Verificar
              </Button>
            </div>
          </form>
        )}
      </CardBody>

      {!inOtpStep && (
        <CardFooter className="flex items-center justify-between">
          <span className="text-sm text-muted">¿No tienes cuenta?</span>
          <Link href="/auth/register" className={buttonClasses({ variant: "tonal", size: "sm" })}>
            Crear cuenta
          </Link>
        </CardFooter>
      )}
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="py-12 text-center text-sm text-muted">Cargando…</div>}>
      <LoginFormInner />
    </Suspense>
  );
}
