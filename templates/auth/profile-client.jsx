"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Input, buttonClasses, errorFor, useToastOptional } from "{{UI_IMPORT}}";
import {
  beginTwoFactorSetupAction,
  changePasswordAction,
  confirmTwoFactorSetupAction,
  disableTwoFactorAction,
  updateProfileAction,
} from "{{AUTH_ACTIONS_IMPORT}}";

export function ProfileClient({ initialUser }) {
  const [name, setName] = useState(initialUser?.name || "");
  const [otpEnabled, setOtpEnabled] = useState(Boolean(initialUser?.otpEnabled));
  const [setupData, setSetupData] = useState(null);
  const [recoveryCodes, setRecoveryCodes] = useState(null);

  const [profileState, profileAction, profilePending] = useActionState(updateProfileAction, null);
  const [pwdState, pwdAction, pwdPending] = useActionState(changePasswordAction, null);
  const [beginState, beginAction, beginPending] = useActionState(beginTwoFactorSetupAction, null);
  const [confirmState, confirmAction, confirmPending] = useActionState(confirmTwoFactorSetupAction, null);
  const [disableState, disableAction, disablePending] = useActionState(disableTwoFactorAction, null);
  const toast = useToastOptional();

  const copyText = async (value, label) => {
    try {
      await navigator.clipboard.writeText(value);
      toast?.success(`${label} copiado al portapapeles`);
    } catch {
      toast?.error("No se pudo copiar al portapapeles");
    }
  };

  const downloadRecoveryCodes = (codes) => {
    const text = `Códigos de recuperación 2FA (${initialUser?.email || "cuenta"})\n\n${codes.join("\n")}\n`;
    const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: "recovery-codes-2fa.txt" });
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    if (profileState?.success && profileState?.name) {
      setName(profileState.name);
    }
  }, [profileState]);

  useEffect(() => {
    if (beginState?.success && beginState?.qrSvg && beginState?.setupToken) {
      setSetupData(beginState);
      setRecoveryCodes(null);
    }
  }, [beginState]);

  useEffect(() => {
    if (confirmState?.success && confirmState?.enabled) {
      setOtpEnabled(true);
      setSetupData(null);
      if (Array.isArray(confirmState.recoveryCodes)) {
        setRecoveryCodes(confirmState.recoveryCodes);
      }
    }
  }, [confirmState]);

  useEffect(() => {
    if (disableState?.success && disableState?.enabled === false) {
      setOtpEnabled(false);
      setSetupData(null);
      setRecoveryCodes(null);
    }
  }, [disableState]);

  const isExternalProvider = Boolean(initialUser?.externalProvider);

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-fg">Mi perfil y seguridad</h1>
          <p className="text-sm text-muted">{initialUser?.email}</p>
        </div>
        <Link href="/dashboard" className={buttonClasses({ variant: "ghost", size: "sm" })}>
          <svg className="size-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="m12 19-7-7 7-7" />
            <path d="M19 12H5" />
          </svg>
          <span>Volver al panel</span>
        </Link>
      </div>

      {isExternalProvider && (
        <Alert tone="info">
          Sesión administrada por proveedor externo ({initialUser.externalProvider}).
        </Alert>
      )}

      <Card>
        <CardHeader title="Datos personales" description="Actualiza tu nombre visible" />
        <CardBody className="space-y-4">
          {profileState?.error && profileState?.message && (
            <Alert tone="danger">{profileState.message}</Alert>
          )}
          {profileState?.success && profileState?.message && (
            <Alert tone="success">{profileState.message}</Alert>
          )}

          <form action={profileAction} className="space-y-4">
            <Input
              name="name"
              label="Nombre"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errorFor(profileState?.errors, "name")}
              required
            />
            <Input
              name="emailDisplay"
              label="Correo electrónico"
              value={initialUser?.email || ""}
              disabled
            />
            <div>
              <Button type="submit" loading={profilePending} disabled={isExternalProvider}>
                Guardar cambios
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Autenticación en dos pasos (2FA)"
          description="Protege tu cuenta con TOTP (Google Authenticator, Authy, 1Password)"
          action={
            <Badge tone={otpEnabled ? "success" : "neutral"} dot>
              {otpEnabled ? "Activo" : "Inactivo"}
            </Badge>
          }
        />
        <CardBody className="space-y-4">
          {recoveryCodes && recoveryCodes.length > 0 && (
            <Alert tone="success" title="Guarda tus códigos de recuperación (se muestran una sola vez)">
              <div className="mt-2 grid grid-cols-2 gap-2 font-mono text-xs">
                {recoveryCodes.map((rc) => (
                  <code key={rc} className="block rounded border border-border bg-surface px-2.5 py-1.5 text-fg">
                    {rc}
                  </code>
                ))}
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button type="button" variant="outline" size="xs" onClick={() => copyText(recoveryCodes.join("\n"), "Códigos de recuperación")}>
                  Copiar códigos
                </Button>
                <Button type="button" variant="ghost" size="xs" onClick={() => downloadRecoveryCodes(recoveryCodes)}>
                  Descargar .txt
                </Button>
              </div>
            </Alert>
          )}

          {disableState?.error && disableState?.message && (
            <Alert tone="danger">{disableState.message}</Alert>
          )}
          {disableState?.success && disableState?.message && (
            <Alert tone="success">{disableState.message}</Alert>
          )}
          {beginState?.error && beginState?.message && (
            <Alert tone="danger">{beginState.message}</Alert>
          )}
          {confirmState?.error && confirmState?.message && (
            <Alert tone="danger">{confirmState.message}</Alert>
          )}

          {!otpEnabled && !setupData && (
            <form action={beginAction}>
              <Button type="submit" variant="tonal" loading={beginPending} disabled={isExternalProvider}>
                Activar 2FA
              </Button>
            </form>
          )}

          {!otpEnabled && setupData && (
            <div className="space-y-4 rounded-ui border border-border bg-surface-2/60 p-4">
              <p className="text-sm text-fg">
                1. Escanea el código QR con tu app de autenticación o ingresa la clave manualmente:
              </p>

              <div
                className="mx-auto w-fit rounded-ui border border-border bg-white p-3"
                dangerouslySetInnerHTML={{ __html: setupData.qrSvg }}
              />

              <div className="text-center space-y-1.5">
                <p className="text-xs text-muted">Clave secreta Base32</p>
                <div className="inline-flex flex-wrap items-center justify-center gap-2">
                  <code className="rounded-ui border border-border bg-surface px-3 py-1 font-mono text-xs font-semibold text-fg">
                    {setupData.secret}
                  </code>
                  <Button type="button" variant="flat-primary" size="xs" onClick={() => copyText(setupData.secret, "Secreto 2FA")}>
                    Copiar
                  </Button>
                </div>
              </div>

              <form action={confirmAction} className="space-y-4">
                <input type="hidden" name="setupToken" value={setupData.setupToken} />
                <Input
                  name="code"
                  label="2. Código de verificación (6 dígitos)"
                  autoComplete="one-time-code"
                  error={errorFor(confirmState?.errors, "code")}
                  required
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="submit" loading={confirmPending}>
                    Confirmar y activar 2FA
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setSetupData(null)}>
                    Cancelar
                  </Button>
                </div>
              </form>
            </div>
          )}

          {otpEnabled && (
            <form action={disableAction} className="space-y-4">
              <Input
                name="password"
                type="password"
                label="Contraseña actual para desactivar 2FA"
                autoComplete="current-password"
                error={errorFor(disableState?.errors, "password")}
                required
              />
              <div>
                <Button type="submit" variant="danger-outline" loading={disablePending}>
                  Desactivar 2FA
                </Button>
              </div>
            </form>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Cambiar contraseña" description="Usa al menos 8 caracteres" />
        <CardBody className="space-y-4">
          {pwdState?.error && pwdState?.message && (
            <Alert tone="danger">{pwdState.message}</Alert>
          )}
          {pwdState?.success && pwdState?.message && (
            <Alert tone="success">{pwdState.message}</Alert>
          )}

          <form action={pwdAction} className="space-y-4">
            <Input
              name="currentPassword"
              type="password"
              label="Contraseña actual"
              autoComplete="current-password"
              error={errorFor(pwdState?.errors, "currentPassword")}
              required
            />
            <Input
              name="newPassword"
              type="password"
              label="Nueva contraseña"
              autoComplete="new-password"
              error={errorFor(pwdState?.errors, "newPassword")}
              required
            />
            <div>
              <Button type="submit" variant="outline" loading={pwdPending} disabled={isExternalProvider}>
                Actualizar contraseña
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}

export default ProfileClient;
