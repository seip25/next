---
name: seip-ui-bootstrap-material
description: >-
  Guidelines and visual patterns for @seip/nextjs UI components and templates built on
  Bootstrap 5.3 + @seip/bootstrap-material (zero Tailwind). Activate when editing or
  creating files under ui/, templates/auth/, templates/admin/, core/cli/ui.js, or core/cli/crud.js.
---

# UI con Bootstrap 5.3 + `@seip/bootstrap-material`

## Reglas base
- **Prohibido Tailwind CSS**: usar únicamente clases de Bootstrap 5.3, clases de `@seip/bootstrap-material` y helpers `.seip-*` de `ui/theme.css`.
- Orden de imports en `globals.css`:
  ```css
  @import "bootstrap/dist/css/bootstrap.min.css";
  @import "@seip/bootstrap-material/css/min";
  @import "../ui/theme.css";
  ```
- `UIProvider` (`ui/provider.jsx`) importa `@seip/bootstrap-material` en `useEffect` para habilitar el efecto ripple y `window.MDL` sin romper SSR.

## Patrones visuales obligatorios (Material Design Lite)
1. **Cards con acción en footer**:
   - Usar `<Card interactive className="h-100 d-flex flex-column">` + `<CardBody>` + `<CardFooter>`.
   - Los enlaces de acción usan `buttonClasses({ variant: "link", size: "sm" })` (renderiza `btn btn-flat btn-flat-primary text-nowrap`, mayúsculas y acentuado automáticamente) o `variant: "link-accent"` (`btn-flat-accent`).
   - Jerarquía de botones (`@seip/bootstrap-material` 1.0.1+): `primary` para la acción principal; `tonal` / `tonal-secondary` / `tonal-accent` para acciones secundarias de énfasis medio (p. ej. "Crear cuenta" en el login o "Guardar cambios" en el perfil); `outline-primary` / `outline-secondary` / `outline-accent` y `flat-primary` / `flat-secondary` / `flat-accent` para énfasis bajo; `flat` para acciones que no se quieren destacar (p. ej. "Desactivar 2FA").
2. **Pantallas de Auth (`/auth/*` y `/admin/login`)**:
   - Card elevada `mdl-shadow-8dp` con header sólido `style={{ background: "var(--mdl-primary)" }}` + texto blanco + ícono SVG + título `h4 fw-normal`.
   - Campos con `<Input material ... />` (`.mdl-textfield` con etiqueta flotante y barra subrayada animada).
   - Login incluye `¿Olvidaste tu contraseña?` (`variant="link"`), botón `Entrar` (`variant="primary"`) y `CardFooter` con `Crear cuenta` (`variant="link-accent"`).
3. **Modales y Confirmaciones (`ui/modal.jsx`)**:
   - Construidos sobre `<dialog className="seip-dialog">` con `.modal-header` (`justify-content-between` y `btn-close` alineado al borde derecho) y `.modal-footer` con dos botones flat en mayúsculas: `CANCELAR` (`variant="flat"`) y `ACEPTAR` (`variant="flat-primary"`, o `danger-ghost` para acciones destructivas).
4. **Header principal en Dashboard / Mobile Admin**:
   - Usar `.mdl-appbar.seip-appbar-accent` para mostrar la línea inferior de acento pink (`border-bottom: 3px solid var(--mdl-accent)`).
   - Usar contenedores `flex-wrap` para evitar overflow horizontal en viewports móviles (`390px`).
5. **Selects y Dark Mode**:
   - `ui/theme.css` incluye `.form-select::picker-icon { display: none; }` y `white-space: nowrap` para evitar doble flecha y salto de línea en Chromium.
   - Modo claro/oscuro usa `data-bs-theme="light|dark|auto"` sincronizado con `window.MDL.setColorScheme(...)` y `THEME_INIT_SCRIPT` anti-FOUC.
