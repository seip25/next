---
name: seip-cache-logger
description: >-
  Invariants for @seip/nextjs Cache (project prefix, memory LRU, native RESP2 Redis, Next.js
  use cache tags, Go cache.go parity) and structured daily Logger with secret redaction.
  Activate when editing core/cache.js, core/logger.js, templates/go/cache.go, or admin cache/logs endpoints.
---

# Caché Prefijado y Logger Estructurado

## Invariantes de `Cache` (`core/cache.js` y `templates/go/cache.go`)
1. **Prefijo de proyecto siempre activo**: Orden de resolución idéntico en Node y Go:
   `Cache.setPrefix()` → `CACHE_PREFIX` → `APP_NAME` → `package.json name` → `"seip"`.
2. **Idempotencia**: `Cache.key(...)` y `Cache.tag(...)` nunca duplican el prefijo si el valor ya empieza por `<prefix>:`.
3. **Redis nativo RESP2 sin dependencias**:
   - Usa `node:net` / `node:tls` cuando existe `REDIS_URL` o `Cache.configure({ driver: "redis", ... })`.
   - **`Cache.clear()` NUNCA usa `FLUSHDB` ni `FLUSHALL`**: recorre con `SCAN cursor MATCH <prefix>:* COUNT 200` y borra solo las claves del proyecto.
4. **Next.js 16 `"use cache"`**:
   - `Cache.applyTags(...)` llama `cacheTag(...)` con fallback seguro fuera del runtime de Next.
   - `Cache.revalidate(tags, "max")` llama `revalidateTag(t, profile)` (Next 16 requiere el segundo parámetro `profile`).
   - `Cache.update(tags)` llama `updateTag(t)` para invalidación inmediata en Server Actions.
5. **Single-flight**: `Cache.remember()` deduplica ejecuciones concurrentes por `fullKey` con `state.inflight`.

## Invariantes de `Logger` (`core/logger.js`)
- Escribe en `<logDir>/YYYY-MM-DD/<type>.log` (JSON Lines: `app`, `error`, `audit`, `request`).
- **Redacción obligatoria**: Redacta automáticamente claves sensibles (`password`, `token`, `secret`, `authorization`, `cookie`, `otp_*`, `api_key`) antes de escribir a disco.
- `safeAction` y `apiHandler` registran automáticamente errores 500 inesperados en `error.log`.
- `/api/admin/logs` y `/api/admin/cache` deben exigir siempre `auth: true` y `roles: ADMIN_ROLES`.
