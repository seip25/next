# AGENTS.md — @seip/nextjs

Guía para agentes de código trabajando en el toolkit `@seip/nextjs` (Next.js 16 App Router, Server Actions, `proxy.js`, VPS PM2/Nginx y Electron Desktop).

## Arquitectura del repositorio

- `bin/cli.js` — Punto de entrada CLI (`seip`, `seip-next`, `seip-nextjs`).
- `core/` — Módulos runtime ESM (Node >= 22, cero dependencias obligatorias): `database`, `model`, `auth`, `otp`, `hash`, `action`, `cache`, `logger`, `metrics`, `admin`, `table`, `validate`, `upload`, `ratelimit`, `security`, `webhooks`, `queue`, `i18n`, `sse`, `health`, `backup`, `cron`, `mailer`, `ia`, `seo`, `ws`, `config`.
- `core/cli/` — Generadores y herramientas CLI (`init`, `deploy`, `auth`, `admin`, `crud`, `desktop`, `ui`, `model`, `migrate`, `go`, `backup`, `doctor`, `ecosystem`, `nginx`, `seo`).
- `ui/` — 26 componentes React + `theme.css` estilizados con **Tailwind CSS v4 (estilo shadcn con temas configurables)** (copiados al proyecto usuario vía `make:ui`).
- `templates/` — Templates editables para `auth/` (`/auth/*` + `/dashboard/*`), `admin/` (`/admin`), y `go/` (`route.go`).
- `index.js` / `index.d.ts` — Exports públicos y tipados TypeScript.
- `scripts/lint.js` — Validador estático de sintaxis, exports, catálogo UI/templates e invariantes de bundler.
- `test/` — Suite `node --test` (incluye pruebas de interoperabilidad Node ↔ Go).

## Invariantes críticos (NO romper)

1. **Cero dependencias obligatorias**: `package.json -> dependencies` debe permanecer `{}` (validado por `scripts/lint.js`). Los paquetes opcionales (`pg`, `mysql2`, `better-sqlite3`, `bcrypt`, `multer`, `ws`) van en `peerDependencies` opcionales.
2. **Seguridad con Turbopack**: Nunca escribir `import("pg")` / `import("bcrypt")` / etc. con literales estáticos en `core/**/*.js`. Usar siempre `core/util/optional.js` (`registerModule`).
3. **Solo Tailwind CSS v4 (estilo shadcn)**: Usar `ui/theme.css` (`@custom-variant dark`, `@theme inline`, tokens `--ui-*`, presets `--theme` / `[data-theme="..."]`) y utilidades Tailwind v4. No reintroducir Bootstrap (`bootstrap`, `@seip/bootstrap-material`, `data-bs-theme`, `mdl-*`, `material-icons`).
4. **Prefijo de caché siempre activo**: Todas las claves/tags pasan por `Cache.prefix()` (`CACHE_PREFIX` → `APP_NAME` → `package.json name` → `"seip"`). En Redis nunca usar `FLUSHDB` global; usar `SCAN MATCH <prefix>:*`.
5. **Rutas y SEO**: Auth vive bajo `/auth/*` (`login`, `register`, `forgot-password`, `reset-password`) y `/dashboard/*` (`dashboard`, `profile`) con `robots: { index: false, follow: false }` en sus layouts y en `/admin/layout.jsx`. `AdminKit` mantiene el panel de modelos **solo lectura** sin exportación CSV y oculta columnas sensibles.
6. **Compatibilidad Windows + Linux**: Normalizar rutas con `/` cuando se devuelven en resultados CLI o imports, generar scripts remotos `.sh` con saltos LF (`\n`), y usar `pathToFileURL()` al importar rutas absolutas en ESM.

## Skills disponibles en `.agents/skills/`

- `seip-ui-tailwind`: Tokens Tailwind CSS v4 estilo shadcn (`ui/theme.css`), temas configurables (`--theme` / `data-theme`), dark mode por clase (`.dark`/`.light` + `seip-theme-change`), `buttonClasses()`, `Input` con toggle de contraseña y `DataTable` (`flat-primary`).
- `seip-models-db`: `Database` multi-dialecto (`node:sqlite`, Postgres, MySQL), transacciones/savepoints, `Model` ORM, `TableQuery` y migraciones/seeds.
- `seip-cache-logger`: `Cache` prefijado (`CACHE_PREFIX`/`APP_NAME`), Redis RESP2 (`SCAN` sin `FLUSHDB`), Next 16 `"use cache"`, paridad `cache.go` y `Logger` diario con redacción.
- `seip-auth-admin`: `Auth` (AES-256-GCM, `proxy.js`, `isNextInternalError`, `better-auth`), `Otp` (TOTP anti-replay, QR), `safeAction`/`apiHandler` y `AdminKit` solo lectura.
- `seip-cli-generators`: Convenciones de `bin/cli.js` (`BOOLEAN_FLAGS`), scaffolds `core/cli/*`, portabilidad Windows+Linux y validación en `scripts/lint.js`.
- `seip-deploy-vps`: Empaquetado `deploy/<version>/`, despliegue SSH/SCP a `/var/www/<app>`, PM2, Nginx existente (`keep`/`update`/`edit`), Certbot y pruebas con WSL.
- `seip-desktop-mode`: Arquitectura `shared`/`webOnly`/`desktopOnly`, `desktop/seip.desktop.json` (`links`), `desktop:sync`, `preload.js` y guards en `Auth.handleProxy`.

## Verificación obligatoria tras cambios

```bash
npm run lint
npm test
```

Si cambias `ui/` o `templates/`:
- Verificar que no queden clases Bootstrap/MDL ni errores de consola.
- Mantener actualizados `UI_COMPONENTS` (`core/cli/ui.js`), `AUTH_TEMPLATE_FILES` (`core/cli/auth.js`), `ADMIN_TEMPLATE_FILES` (`core/cli/admin.js`) y `GO_TEMPLATE_FILES` (`core/cli/go.js`).
- Si agregas o cambias APIs públicas en `core/`, sincronizar `index.js`, `index.d.ts` y `README.md`.
