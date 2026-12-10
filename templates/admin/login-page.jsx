"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, CardHeader, Input, errorFor } from "{{UI_IMPORT}}";
import { adminLoginAction, adminVerifyOtpAction } from "../actions";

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
    <div className="flex min-h-dvh items-center justify-center bg-surface-2/40 px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader
          title={inOtpStep ? "Verificación en dos pasos" : "Acceso al Panel Admin"}
          description={
            inOtpStep
              ? `Ingresa el código para ${challengeEmail}`
              : "Autentícate con tu cuenta de administrador"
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
                placeholder="admin@example.com"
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

              <Button type="submit" block loading={loginPending}>
                Continuar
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
                label={useRecovery ? "Código de recuperación" : "Código de autenticación (6 dígitos)"}
                placeholder={useRecovery ? "ABCD-EFGH" : "000000"}
                inputMode={useRecovery ? "text" : "numeric"}
                autoComplete="one-time-code"
                autoFocus
                error={errorFor(otpState?.errors, "code")}
                required
              />

              <div className="flex items-center justify-between text-xs">
                <button
                  type="button"
                  onClick={() => setUseRecovery((v) => !v)}
                  className="text-primary hover:underline"
                >
                  {useRecovery ? "Usar app autenticadora" : "Usar código de recuperación"}
                </button>
                <button
                  type="button"
                  onClick={() => setChallengeToken("")}
                  className="text-muted hover:text-fg"
                >
                  Cambiar cuenta
                </button>
              </div>

              <Button type="submit" block loading={otpPending}>
                Verificar e ingresar
              </Button>
            </form>
          )}
        </CardBody>
      </Card>
    </div>
  );
}

export default function AdminLoginPage() {
  return (
    <Suspense fallback={<div className="flex min-h-dvh items-center justify-center text-sm text-muted">Cargando…</div>}>
      <LoginFormInner />
    </Suspense>
  );
}
