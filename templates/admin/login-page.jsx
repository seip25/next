"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardHeader, CardTitle, CardDescription, Input, errorFor } from "{{UI_IMPORT}}";
import { adminLoginAction, adminVerifyOtpAction } from "../actions";

function ShieldIcon() {
  return (
    <div className="inline-flex size-10 items-center justify-center rounded-ui bg-primary/10 text-primary">
      <svg className="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
    </div>
  );
}

function LoginFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextUrl = searchParams.get("from") || "/admin";

  const [loginState, loginFormAction, loginPending] = useActionState(adminLoginAction, null);
  const [otpState, otpFormAction, otpPending] = useActionState(adminVerifyOtpAction, null);

  const [email, setEmail] = useState("");
  const [challengeToken, setChallengeToken] = useState("");
  const [challengeEmail, setChallengeEmail] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);

  useEffect(() => {
    if (loginState?.values?.email) {
      setEmail(loginState.values.email);
    }
    if (loginState?.success && loginState?.requiresOtp && loginState?.challengeToken) {
      setChallengeToken(loginState.challengeToken);
      setChallengeEmail(loginState.email || "");
      setUseRecovery(false);
    } else if (loginState?.success && loginState?.redirectTo) {
      router.replace(loginState.redirectTo);
    }
  }, [loginState, router]);

  useEffect(() => {
    if (otpState?.success && otpState?.redirectTo) {
      router.replace(otpState.redirectTo);
    } else if (otpState?.code === "CHALLENGE_EXPIRED") {
      setChallengeToken("");
    }
  }, [otpState, router]);

  const inOtpStep = Boolean(challengeToken);

  return (
    <div className="min-h-dvh flex items-center justify-center bg-surface-2/50 px-4 py-12">
      <Card className="w-full max-w-md shadow-sm">
        <CardHeader className="space-y-3">
          <ShieldIcon />
          <div>
            <CardTitle className="text-xl">
              {inOtpStep ? "Verificación en dos pasos" : "Panel Admin"}
            </CardTitle>
            <CardDescription>
              {inOtpStep
                ? `Ingresa el código para ${challengeEmail}`
                : "Acceso restringido a administradores."}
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

              <div className="flex justify-end pt-2">
                <Button type="submit" loading={loginPending}>
                  Continuar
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
                label={useRecovery ? "Código de recuperación" : "Código 2FA (6 dígitos)"}
                inputMode={useRecovery ? "text" : "numeric"}
                autoComplete="one-time-code"
                autoFocus
                error={errorFor(otpState?.errors, "code")}
                required
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div className="flex gap-1">
                  <Button
                    type="button"
                    variant="link"
                    size="xs"
                    onClick={() => setUseRecovery((v) => !v)}
                  >
                    {useRecovery ? "Usar app" : "Recuperación"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => setChallengeToken("")}
                  >
                    Cambiar
                  </Button>
                </div>
                <Button type="submit" loading={otpPending}>
                  Verificar
                </Button>
              </div>
            </form>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh flex items-center justify-center text-sm text-muted">Cargando…</div>}>
      <LoginFormInner />
    </Suspense>
  );
}
