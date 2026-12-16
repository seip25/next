---
name: seip-cli-generators
description: >-
  Conventions for developing and maintaining @seip/nextjs CLI commands and file scaffolds
  under bin/cli.js, core/cli/*.js, templates/*, and scripts/lint.js. Activate when adding
  new CLI commands, flags, templates, or modifying project scaffolding logic.
---

# Generadores CLI de `@seip/nextjs`

## Reglas al agregar o modificar comandos en `bin/cli.js` y `core/cli/`
1. **Flags booleanos**: Todo flag sin valor (`--auth`, `--admin`, `--agents`, `--pack-only`, `--no-ui`, etc.) DEBE declararse en `BOOLEAN_FLAGS` en `bin/cli.js`; si no, `parseArgs` consumirá el siguiente argumento posicional como su valor.
2. **Carga temprana de `.env`**: `bin/cli.js` llama `loadEnvFiles()` **antes** de importar módulos que leen `DB_TYPE`/`DATABASE_URL`, y cierra pools con `Database.closeAll()` al finalizar (salvo daemons como `ws:start` que retornan `{ keepAlive: true }`).
3. **Auto-detección de proyecto Next.js**:
   - Soportar tanto `src/` (`src/app`, `src/models`, `src/ui`, `src/proxy.{js,ts}`) como estructura en raíz (`app/`, `models/`, `ui/`, `proxy.{js,ts}`).
   - Resolver alias `@/*` leyendo `tsconfig.json` / `jsconfig.json` (tolerando comentarios) con fallback a rutas relativas POSIX.
4. **Respeto a archivos del usuario**:
   - Sin `--force`, nunca sobrescribir archivos existentes (registrarlos en `skipped`).
   - Con `--force`, si el contenido cambió, crear respaldo `<archivo>.bak` antes de sobrescribir.
5. **Portabilidad Windows + Linux**:
   - Normalizar siempre rutas devueltas en arrays (`copied`, `skipped`, `backedUp`) e imports con `.split(path.sep).join("/")`.
   - Usar `pathToFileURL(absPath).href` para `import()` dinámicos de archivos del proyecto usuario.
   - En tests que corren en Windows sin privilegios de admin, evitar depender de `fs.symlink(..., "dir")` (usar `"junction"` con fallback).
6. **Validación en `scripts/lint.js`**:
   - Si agregas o renombras archivos en `ui/`, `templates/auth/`, `templates/admin/` o `templates/go/`, actualizar `UI_COMPONENTS`, `AUTH_TEMPLATE_FILES`, `ADMIN_TEMPLATE_FILES` o `GO_TEMPLATE_FILES`.
   - Ejecutar siempre `npm run lint` y `npm test` al terminar.
