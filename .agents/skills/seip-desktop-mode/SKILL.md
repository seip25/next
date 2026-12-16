---
name: seip-desktop-mode
description: >-
  Architecture and rules for @seip/nextjs Desktop Mode (Electron), shared/webOnly/desktopOnly
  routing, declarative route links (`desktop/seip.desktop.json`), `desktop:sync`, and IPC preload.
  Activate when working on core/cli/desktop.js, core/config.js, core/seo.js, or proxy target guards.
---

# Desktop Mode escalable (`desktop/` + `desktop:sync`)

## Principios de arquitectura
1. **Cero duplicación de código**: Páginas, servicios, modelos, acciones y UI viven en `src/` (o raíz). `desktop/app/` solo contiene:
   - Shims auto-generados de 1–3 líneas con la cabecera `// @seip-desktop-auto-generated` que re-exportan desde `../src/app/...`.
   - Rutas `desktop-only` escritas a mano por el desarrollador (nunca son sobrescritas por `syncDesktopRoutes`).
2. **Configuración declarativa (`desktop/seip.desktop.json`)**:
   - `webOnly`: grupos `(web)` o prefijos (`/pricing`, `/blog`) excluidos del build de Desktop.
   - `desktopOnly`: grupos `(desktop)` o prefijos (`/desktop`) excluidos del sitemap (`core/seo.js`) y bloqueables en Web.
   - `links`: mapeos directos de rutas (ej. `{ "/": "/dashboard", "/desktop/profile": "/dashboard/profile" }`) que generan shims apuntando al archivo fuente en `src/app/`.
3. **Guards en runtime**:
   - `Config.isDesktop()`, `Config.isWeb()`, `Config.target()`.
   - `Auth.handleProxy(request, { desktopOnlyRoutes, webOnlyRoutes, desktopFallback, webFallback })`.
4. **Seguridad Electron**:
   - `BrowserWindow` siempre con `nodeIntegration: false`, `contextIsolation: true`, `sandbox: true`.
   - IPC acotado vía `desktop/main/preload.js` (`window.seipDesktop`).
   - Servidor standalone en `utilityProcess` escuchando solo en `127.0.0.1` (puerto dinámico), con `USER_DATA_PATH` y `.jwt-secret` por instalación en `userData`.
