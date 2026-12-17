---
name: seip-ui-tailwind
description: >-
  Guidelines and visual patterns for @seip/nextjs UI components and templates built on
  Tailwind CSS v4 (shadcn-style semantic tokens + configurable color presets).
  Activate when editing or creating files under ui/, templates/auth/, templates/admin/,
  core/cli/ui.js, or core/cli/crud.js.
---

# UI Kit (@seip/nextjs + Tailwind CSS v4 shadcn-style)

## Tokens y temas configurables (`ui/theme.css`)
- Usa `@custom-variant dark (&:where(.dark, .dark *));` y `@theme inline`.
- Clases semánticas disponibles en todos los componentes y templates:
  `bg-surface`, `bg-surface-2`, `text-fg`, `text-muted`, `border-border`, `bg-primary`, `text-primary-fg`, `text-primary`, `bg-danger`, `text-danger`, `bg-success`, `text-success`, `bg-warning`, `bg-info`, `ring-ring`, `rounded-ui`.
- **Temas configurables**:
  - Por CLI al crear/actualizar: `npx seip init --theme=emerald` o `npx seip make:ui --theme=indigo --force` (escribe el preset dentro de los bloques `/* @seip-theme-*-start */` en `ui/theme.css`).
  - En runtime: `<html data-theme="teal">` (soporta `zinc` por defecto, `slate`, `green`, `emerald`, `teal`, `blue`, `indigo`, `violet`, `rose`, `amber`, `orange`) para claro, `.dark` y `prefers-color-scheme: dark`.

## Dark Mode y sincronización
- `ThemeToggle` (`ui/theme-toggle.jsx`) alterna `.dark` / `.light` en `document.documentElement` (y ninguna clase en modo `"system"`).
- Emite y escucha `window.dispatchEvent(new CustomEvent("seip-theme-change", { detail: mode }))` para mantener sincronizados múltiples `ThemeToggle` en la misma pestaña y la ventana de Preferencias de Electron (`templates/desktop/main/seip-host.js`).

## Patrones de componentes
- **`Button` y enlaces**: Nunca anides `<Button>` dentro de `<Link>`. Usa `<Link href="..." className={buttonClasses({ variant: "tonal" | "flat-primary" | "outline" | "link", size: "sm" })}>`.
- **`Input`**: Componente cliente con toggle automático de contraseña (`passwordToggle = true` cuando `type="password"`). Usa iconos SVG inline (sin fuentes externas).
- **`DataTable`**: `exportable = false` por defecto; acciones de fila no destructivas usan `variant="flat-primary"` (ej. `Editar`) y las destructivas `variant="danger-ghost"` con `confirm`.
- **`CardFooter`**: Respeta cualquier clase `justify-*` que pases en `className`; si no pasas ninguna, usa `justify-end`.
- **`Drawer` y `Shell`**: Pasa `inDrawer` al contenido dentro de `<Drawer>` para no duplicar la cabecera del menú en móvil.
- **Next.js 16 `cacheComponents`**: Nunca uses `export const dynamic = "force-dynamic"` en templates ni CRUDs; envuelve `cookies()` / `connection()` en `<Suspense fallback={<Skeleton ... />}>`.
