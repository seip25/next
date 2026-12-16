---
name: seip-auth-admin
description: >-
  Security invariants for @seip/nextjs Auth (AES-256-GCM encrypted sessions, proxy.js, RBAC,
  better-auth bridge), 2FA/OTP (TOTP anti-replay, QR SVG/terminal, recovery codes),
  safeAction/apiHandler, and read-only AdminKit. Activate when editing core/auth.js, core/otp.js,
  core/action.js, core/admin.js, templates/auth/*, or templates/admin/*.
---

# Auth, 2FA/OTP, Server Actions y Panel Admin

## Reglas de `Auth` (`core/auth.js`) y `Action` (`core/action.js`)
1. **Sin secreto por defecto**: `Auth` jamás firma tokens sin `JWT_SECRET` (mínimo 32 caracteres en producción).
2. **Next.js 16 `proxy.js` y control-flow interno**:
   - Nunca recomendar `serverExternalPackages: ["@seip/nextjs"]` (rompe `next/headers` `cookies()`).
   - Siempre re-lanzar errores internos de Next (`isNextInternalError`: `NEXT_REDIRECT`, `NEXT_NOT_FOUND`, `DYNAMIC_SERVER_USAGE`, `HANGING_PROMISE_REJECTION`, `REACT_POSTPONE`) en `Auth`, `safeAction` y `apiHandler`.
   - `Auth.handleProxy()` ordena `roleRoutes` por especificidad (prefijos más largos primero), soporta `Authorization: Bearer`, `desktopOnlyRoutes` / `webOnlyRoutes`, y evita bucles de redirección con `guestOnlyRoutes`.
3. **Revocación persistente**: `Auth.logout()` revoca `_sessionId` en memoria y disco (`<userDataDir>/database/.revoked-sessions.json` en producción).
4. **Rutas de Auth**: `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password` + `/dashboard` y `/dashboard/profile` con `robots: { index: false, follow: false }`.

## Reglas de `Otp` (`core/otp.js`)
- TOTP RFC 6238 con protección **anti-replay** (`otp_last_step`): nunca aceptar el mismo paso temporal ni uno anterior.
- Tokens de challenge 2FA (`createTwoFactorChallenge` / `verifyTwoFactorChallenge`) llevan marca específica y jamás son aceptados por `Auth.verifyToken()` como sesiones completas.
- Códigos de recuperación de un solo uso almacenados hasheados y eliminados al consumirse.

## Reglas de `AdminKit` (`core/admin.js` y `templates/admin/*`)
- Panel de modelos **estrictamente solo lectura** (`exportable={false}`, sin botones de escritura ni CSV).
- `AdminKit.registerModels()` acepta subclases de `Model`, `{ model, ...overrides }`, y **fuentes custom solo lectura** (`{ slug, label, columns, query }`).
- `sanitizeRow()` e `introspectModel()` omiten siempre `hidden: true` y columnas sensibles (`password`, `secret`, `otp_*`, `token`, `hash`, `private_key`).
- En `npx seip admin`, 2FA viene **activo por defecto** mostrando el QR ASCII en terminal (`Otp.toTerminal`) y los códigos de recuperación una única vez.
