"use client";

import { useActionState, useEffect, useState } from "react";
import Link from "next/link";
import { Alert, Badge, Button, Card, CardBody, CardHeader, Input, errorFor } from "{{UI_IMPORT}}";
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
    <div className="mx-auto d-flex flex-column gap-4" style={{ maxWidth: "48rem" }}>
      <div className="d-flex flex-wrap align-items-center justify-content-between gap-3">
        <div>
          <h1 className="h4 mb-1 fw-semibold">Mi perfil y seguridad</h1>
          <p className="mb-0 small text-body-secondary">{initialUser?.email}</p>
        </div>
        <Link href="/dashboard" className="text-decoration-none">
          <Button variant="primary" size="sm">Volver al panel</Button>
        </Link>
      </div>

      {isExternalProvider && (
        <Alert tone="info">
          Sesión administrada por proveedor externo ({initialUser.externalProvider}).
        </Alert>
      )}

      <Card>
        <CardHeader title="Datos personales" description="Actualiza tu nombre visible" />
        <CardBody className="d-flex flex-column gap-3">
          {profileState?.error && profileState?.message && (
            <Alert tone="danger">{profileState.message}</Alert>
          )}
          {profileState?.success && profileState?.message && (
            <Alert tone="success">{profileState.message}</Alert>
          )}

          <form action={profileAction} className="d-flex flex-column gap-3">
            <Input
              material
              name="name"
              label="Nombre"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={errorFor(profileState?.errors, "name")}
              required
            />
            <Input
              material
              name="emailDisplay"
              label="Correo electrónico"
              value={initialUser?.email || ""}
              disabled
            />
            <div>
              <Button type="submit" variant="primary" loading={profilePending} disabled={isExternalProvider}>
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
        <CardBody className="d-flex flex-column gap-3">
          {recoveryCodes && recoveryCodes.length > 0 && (
            <Alert tone="success" title="Guarda tus códigos de recuperación (se muestran una sola vez)">
              <div className="row g-2 mt-1 font-monospace small">
                {recoveryCodes.map((rc) => (
                  <div key={rc} className="col-6">
                    <code className="d-block rounded px-2 py-1 bg-body">{rc}</code>
                  </div>
                ))}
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
              <Button type="submit" variant="primary" loading={beginPending} disabled={isExternalProvider}>
                Activar 2FA
              </Button>
            </form>
          )}

          {!otpEnabled && setupData && (
            <div className="p-3 border rounded bg-body-tertiary d-flex flex-column gap-3">
              <p className="mb-0 small">
                1. Escanea el código QR con tu app de autenticación o ingresa la clave manualmente:
              </p>

              <div
                className="mx-auto p-3 bg-white border rounded"
                style={{ width: "fit-content" }}
                dangerouslySetInnerHTML={{ __html: setupData.qrSvg }}
              />

              <div className="text-center">
                <p className="mb-1 small text-body-secondary">Clave secreta Base32</p>
                <code className="d-inline-block rounded px-3 py-1 bg-body font-monospace small fw-semibold">
                  {setupData.secret}
                </code>
              </div>

              <form action={confirmAction} className="d-flex flex-column gap-3">
                <input type="hidden" name="setupToken" value={setupData.setupToken} />
                <Input
                  material
                  name="code"
                  label="2. Código de verificación (6 dígitos)"
                  autoComplete="one-time-code"
                  error={errorFor(confirmState?.errors, "code")}
                  required
                />
                <div className="d-flex flex-wrap gap-2">
                  <Button type="submit" variant="primary" loading={confirmPending}>
                    Confirmar y activar 2FA
                  </Button>
                  <Button type="button" variant="flat" onClick={() => setSetupData(null)}>
                    Cancelar
                  </Button>
                </div>
              </form>
            </div>
          )}

          {otpEnabled && (
            <form action={disableAction} className="d-flex flex-column gap-3">
              <Input
                material
                name="password"
                type="password"
                label="Contraseña actual para desactivar 2FA"
                autoComplete="current-password"
                error={errorFor(disableState?.errors, "password")}
                required
              />
              <div>
                <Button type="submit" variant="flat" loading={disablePending}>
                  Desactivar 2FA
                </Button>
              </div>
            </form>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Cambiar contraseña" description="Usa al menos 8 caracteres" />
        <CardBody className="d-flex flex-column gap-3">
          {pwdState?.error && pwdState?.message && (
            <Alert tone="danger">{pwdState.message}</Alert>
          )}
          {pwdState?.success && pwdState?.message && (
            <Alert tone="success">{pwdState.message}</Alert>
          )}

          <form action={pwdAction} className="d-flex flex-column gap-3">
            <Input
              material
              name="currentPassword"
              type="password"
              label="Contraseña actual"
              autoComplete="current-password"
              error={errorFor(pwdState?.errors, "currentPassword")}
              required
            />
            <Input
              material
              name="newPassword"
              type="password"
              label="Nueva contraseña"
              autoComplete="new-password"
              error={errorFor(pwdState?.errors, "newPassword")}
              required
            />
            <div>
              <Button type="submit" variant="primary" loading={pwdPending} disabled={isExternalProvider}>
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
