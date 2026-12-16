"use client";

import { Suspense, useActionState, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Alert, Button, Card, CardBody, Input, errorFor } from "{{UI_IMPORT}}";
import { adminLoginAction, adminVerifyOtpAction } from "../actions";

function ShieldIcon() {
  return (
    <svg width="40" height="40" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4zm0 10.99h7c-.53 4.12-3.28 7.79-7 8.94V12H5V6.3l7-3.11v8.8z" />
    </svg>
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
    <div className="min-vh-100 d-flex align-items-center justify-content-center px-3 py-5">
      <Card className="w-100 mdl-shadow-8dp" style={{ maxWidth: "26rem" }}>
        <div className="card-header text-white py-4 px-4 border-0" style={{ background: "var(--mdl-primary)" }}>
          <ShieldIcon />
          <h1 className="h4 fw-normal mb-0 mt-2">
            {inOtpStep ? "Verificación en dos pasos" : "Panel Admin"}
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

              <div className="d-flex justify-content-end mt-4">
                <Button type="submit" loading={loginPending}>
                  Continuar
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
                label={useRecovery ? "Código de recuperación" : "Código 2FA (6 dígitos)"}
                inputMode={useRecovery ? "text" : "numeric"}
                autoComplete="one-time-code"
                autoFocus
                error={errorFor(otpState?.errors, "code")}
                required
              />

              <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mt-4">
                <div className="d-flex gap-1">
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
                    variant="flat"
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
    <Suspense fallback={<div className="min-vh-100 d-flex align-items-center justify-content-center small text-body-secondary">Cargando…</div>}>
      <LoginFormInner />
    </Suspense>
  );
}
