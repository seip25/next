---
name: seip-models-db
description: >-
  Guidelines and invariants for @seip/nextjs Database (SQLite node:sqlite, Postgres, MySQL),
  Model ORM, TableQuery, and SQL/JS migrations & seeds. Activate when editing core/database.js,
  core/model.js, core/table.js, core/cli/model.js, or core/cli/migrate.js.
---

# Models, Database, TableQuery y Migraciones

## Reglas de `Database` (`core/database.js`)
- **Cero dependencias obligatorias**: En Node >= 22.13 usa `node:sqlite` nativo; drivers externos (`pg`, `mysql2/promise`, `better-sqlite3`) se resuelven siempre vía `core/util/optional.js` (`registerModule`).
- **Multi-dialecto seguro**: Las queries usan placeholders `?` portables; `toPostgresSql()` convierte `?` → `$1, $2` ignorando literales string, comentarios `--`/`/* */`, dollar-quotes `$$...$$` y operadores JSON (`?|`, `?&`).
- **Transacciones aisladas**: `db.transaction()` usa `AsyncLocalStorage` en SQLite para no absorber queries de otras requests concurrentes y soporta transacciones anidadas mediante `SAVEPOINT`.
- **Filas planas**: `node:sqlite` retorna objetos con prototipo nulo; `Database` siempre los convierte a objetos planos serializables para Next.js Server/Client Components.
- **Standalone**: Recordar `registerModule("pg", pg)` si la app usa `output: "standalone"` con driver externo.

## Reglas de `Model` (`core/model.js`)
- **Validación de condiciones**: Nunca descartar silenciosamente condiciones inválidas o `undefined` en `buildWhere()` — lanzar error para evitar `SELECT`/`DELETE` masivos accidentales.
- **Seguridad de columnas**: `hash: true` hashea automáticamente con `Hash.make()` (scrypt) y protege contra strings vacíos en updates; `hidden: true` oculta el campo por defecto (solo visible con `{ withHidden: true }`).
- **DDL y PKs**: Soportar PKs enteros autoincrementales y `uuid`/string (generados automáticamente en `create()`), escapar defaults string y mapear booleans por dialecto.
- **Caché**: Toda mutación (`create`, `createMany`, `update`, `delete`, `restore`, `increment`, `decrement`) invalida automáticamente `Model.getCacheTag()` (siempre prefijado vía `Cache`).

## `TableQuery` y Migraciones (`core/table.js`, `core/cli/migrate.js`)
- `TableQuery.parse()` solo acepta columnas en las whitelists `sortable`/`filterable` y usa `ESCAPE '!'` portable en `LIKE`.
- El splitter SQL de migraciones respeta `$$...$$`, ignora comentarios en bloque y divide `up`/`down` únicamente en la línea `-- Down`.
- Las migraciones crean primero las tablas referenciadas por claves foráneas (`references`).
