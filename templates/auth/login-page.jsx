"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardFooter, Input, buttonClasses, errorFor } from "{{UI_IMPORT}}";
import { loginAction, verifyLoginOtpAction } from "{{AUTH_ACTIONS_IMPORT}}";

function AccountIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 3c1.66 0 3 1.34 3 3s-1.34 3-3 3-3-1.34-3-3 1.34-3 3-3zm0 14.2c-2.5 0-4.71-1.28-6-3.22.03-1.99 4-3.08 6-3.08 1.99 0 5.97 1.09 6 3.08-1.29 1.94-3.5 3.22-6 3.22z" />
    </svg>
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
    <Card className="w-100 mdl-shadow-8dp">
      <div className="card-header text-white py-4 px-4 border-0" style={{ background: "var(--mdl-primary)" }}>
        <AccountIcon />
        <h1 className="h4 fw-normal mb-0 mt-2">
          {inOtpStep ? "Verificación en dos pasos" : "Iniciar sesión"}
        </h1>
        {inOtpStep && (
          <p className="mb-0 mt-1 small" style={{ opacity: 0.85 }}>
            Ingresa el código para {challengeEmail}
          </p>
        )}
      </div>

      <CardBody className="p-4">
        {!inOtpStep ? (
          <form key="login-form" action={loginFormAction}>
            <input type="hidden" name="next" value={nextUrl} />

            {loginState?.error && loginState?.message && (
              <Alert tone="danger" className="mb-3">{loginState.message}</Alert>
            )}

            <Input
              material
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
              material
              name="password"
              type="password"
              label="Contraseña"
              autoComplete="current-password"
              error={errorFor(loginState?.errors, "password")}
              required
            />

            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-4">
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
          <form key="otp-form" action={otpFormAction}>
            <input type="hidden" name="challengeToken" value={challengeToken} />

            {otpState?.error && otpState?.message && (
              <Alert tone="danger" className="mb-3">{otpState.message}</Alert>
            )}

            <Input
              material
              name="code"
              type="text"
              label="Código 2FA o de recuperación"
              autoComplete="one-time-code"
              error={errorFor(otpState?.errors, "code")}
              required
            />

            <div className="d-flex justify-content-between align-items-center gap-2 mt-4">
              <Button
                type="button"
                variant="flat"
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
        <CardFooter className="justify-content-between px-3">
          <span className="small text-body-secondary ps-2">¿No tienes cuenta?</span>
          <Link href="/auth/register" className={buttonClasses({ variant: "link-accent", size: "sm" })}>
            Crear cuenta
          </Link>
        </CardFooter>
      )}
    </Card>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="text-center py-5 small text-body-secondary">Cargando…</div>}>
      <LoginFormInner />
    </Suspense>
  );
}
