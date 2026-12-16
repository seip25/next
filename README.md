# @seip/nextjs

> Toolkit listo para producción para **Next.js 16 (App Router, Server Actions, Route Handlers, `proxy.js`)**
> y **apps de escritorio con Electron**. Pensado para despliegues propios (VPS con PM2 + Nginx) y
> software de escritorio, con cero dependencias obligatorias.

```bash
npm install @seip/nextjs
```

| Módulo | Para qué sirve | Import |
| --- | --- | --- |
| [`Database`](#-base-de-datos) | SQLite (nativo), PostgreSQL y MySQL con singleton, transacciones y paginación | `@seip/nextjs/database` |
| [`Model`](#-modelos-orm) | ORM liviano: esquema, CRUD, relaciones, soft delete, hash automático y revalidación de caché | `@seip/nextjs/model` |
| [Migraciones y seeds](#-migraciones-y-seeds) | Diff automático de modelos contra la BD, `up`/`down`, lotes y seeds | CLI |
| [`Auth`](#-autenticación) | Sesiones cifradas (AES-256-GCM + HMAC), RBAC, challenges 2FA y guard para `proxy.js` | `@seip/nextjs/auth` |
| [`Otp`](#-2fa--otp-totp-códigos-de-recuperación-y-email) | 2FA con TOTP (RFC 6238), QR SVG/terminal sin dependencias, recovery codes y Email OTP | `@seip/nextjs/otp` |
| [`Action`](#-server-actions-y-route-handlers) | `safeAction` (Server Actions), `apiHandler` (Route Handlers) y `HttpError` | `@seip/nextjs/action` |
| [`Hash`](#-hash-de-contraseñas) | `scrypt` nativo (con soporte para hashes `bcrypt` existentes) | `@seip/nextjs/hash` |
| [`RateLimit`](#-rate-limit) | Límite de requests por IP real (detrás de nginx) | `@seip/nextjs/ratelimit` |
| [`Validator`](#-validación) | Validación declarativa con i18n, `trim`, `coerce`, anti mass-assignment y XSS | `@seip/nextjs/validate` |
| [`Upload`](#-subida-de-archivos) | Subida segura, magic bytes, `delete()`, ETag `304` y `Range` `206` | `@seip/nextjs/upload` |
| [`TableQuery`](#-tablequery-listados-con-búsqueda-filtros-y-orden) | Búsqueda, filtros, orden y paginación del lado del servidor sin SQL injection | `@seip/nextjs/table` |
| [UI (`make:ui`)](#-ui-componentes-con-bootstrap-5--seipbootstrap-material) | Componentes Bootstrap 5.3 + `@seip/bootstrap-material` copiados a `src/ui`: DataTable, Toast, Modal, Combobox, CommandPalette… | CLI |
| [`Metrics`](#-métricas-del-servidor) | Telemetría real de CPU, RAM, disco, proceso Node y latencia de BD | `@seip/nextjs/metrics` |
| [Panel Admin (`admin`)](#-panel-de-administración-cli--roles--datatable) | Panel listo para usar con 2FA, roles, métricas, caché (purga total/por tag), visor de logs (`/admin/logs`) y modelos/fuentes solo lectura | `@seip/nextjs/admin` + CLI |
| [Auth Templates (`make:auth`)](#-auth-templates-better-auth-y-mailer-en-desarrollo) | Páginas Material en `/auth/*` + `/dashboard/*` (login, register, reset, profile 2FA), `proxy.js/ts` y puente `better-auth` | CLI |
| [`Cache`](#-caché-con-prefijo-redis-y-use-cache) | Tags y claves con prefijo (`CACHE_PREFIX`/`APP_NAME`), `use cache`, memoria LRU y cliente Redis nativo (`REDIS_URL`) | `@seip/nextjs/cache` |
| [`Logger`](#-logger-estructurado-y-visor-en-admin) | Logs por carpeta diaria (`logs/YYYY-MM-DD/*.log`), redacción de secretos y registro automático de errores 500 | `@seip/nextjs/logger` |
| [`Security`](#-seguridad-headers-y-csp) | Headers OWASP, CSP nonce y verificación CSRF `Origin` para Next.js | `@seip/nextjs/security` |
| [`Webhooks` y `ApiKey`](#-webhooks-y-api-keys) | Firma/verificación HMAC (`t=...,v1=...` y `sha256=...`) con reintentos + gestión de API Keys por scope | `@seip/nextjs/webhooks` |
| [`Queue`](#-cola-de-trabajos-queue) | Cola persistente en BD con reintentos, backoff exponencial y worker | `@seip/nextjs/queue` |
| [`I18n`](#-i18n-multilenguaje) | Diccionarios JSON, pluralización, interpolación y detección de `Accept-Language` | `@seip/nextjs/i18n` |
| [`Sse`](#-sse-en-nodejs) | Streams `text/event-stream` y hub pub/sub en Node para Route Handlers | `@seip/nextjs/sse` |
| [`Health`](#-health-checks) | Endpoint `/api/health` y diagnóstico de BD, Caché/Redis y sistema | `@seip/nextjs/health` |
| [`Backup`](#-backups-de-base-de-datos) | Respaldos comprimidos (`VACUUM INTO`, `pg_dump`, `mysqldump`), restauración y rotación | `@seip/nextjs/backup` + CLI |
| [CRUD Generator (`make:crud`)](#-generador-de-crud-makecrud) | Genera Server Actions, formulario validado, `<DataTable>` y rutas list/new/edit para cualquier Modelo | CLI |
| [Go Routes (`make:go`)](#-go-route-handlers-routego-en-nextjs-165) | Auth compatible, caché prefijado, webhooks HMAC, hub SSE, métricas en vivo y modelos en `route.go` | CLI |
| [`Cron`](#-cron-tareas-programadas) | Scheduler 5 campos + presets sin dependencias y seguro ante HMR | `@seip/nextjs/cron` |
| [`Mailer`](#-mailer-smtp-y-resend) | SMTP nativo (`node:net`/`node:tls`), Resend HTTP y fallback automático a consola en desarrollo | `@seip/nextjs/mailer` |
| [`IA`](#-ia-con-anti-fuga-de-tokens) | DeepSeek, OpenAI, Claude y Gemini con caché TTL y cuotas | `@seip/nextjs/ia` |
| [`Seo`](#-seo-sitemap-y-robots) | `sitemap.xml` y `robots.txt` que excluyen rutas privadas | `@seip/nextjs/seo` |
| [`WebSocketManager`](#-websocket) | Servidor WebSocket con salas y auth (worker de PM2) | `@seip/nextjs/ws` |
| [`Config`](#-config-y-modo-desktop) | Rutas de la app y datos de usuario (VPS / Electron) | `@seip/nextjs/config` |
| [Init (`init`)](#-cli) | Inicializa un proyecto Next.js con `.env`, `JWT_SECRET`, `standalone`, Bootstrap Material y estructura base | CLI |
| [Deploy VPS (`deploy`)](#-despliegue-en-vps-pm2--nginx) | Empaqueta `deploy/<version>/` (`ecosystem.config.cjs`, `nginx.conf`, `.tar.gz`) y despliega por SSH/SCP a `/var/www/<app>` | CLI |
| [Desktop (`make:desktop` / `desktop:sync`)](#-aplicación-de-escritorio-electron) | Carpeta `desktop/` separada: ruta inicial, rutas excluidas, auto login offline, menús, manual, preferencias, sin secretos del servidor e instaladores | CLI |

---

## Índice

- [Requisitos](#-requisitos)
- [Instalación](#-instalación)
- [Variables de entorno](#-variables-de-entorno)
- [Base de datos](#-base-de-datos)
- [Modelos (ORM)](#-modelos-orm)
- [Migraciones y seeds](#-migraciones-y-seeds)
- [Autenticación](#-autenticación)
- [Auth Templates, better-auth y Mailer en desarrollo](#-auth-templates-better-auth-y-mailer-en-desarrollo)
- [2FA / OTP](#-2fa--otp-totp-códigos-de-recuperación-y-email)
- [Caché con prefijo, Redis y use cache](#-caché-con-prefijo-redis-y-use-cache)
- [Logger estructurado y visor en Admin](#-logger-estructurado-y-visor-en-admin)
- [Server Actions y Route Handlers](#-server-actions-y-route-handlers)
- [Hash de contraseñas](#-hash-de-contraseñas)
- [Rate limit](#-rate-limit)
- [Seguridad, headers y CSP](#-seguridad-headers-y-csp)
- [Webhooks y API Keys](#-webhooks-y-api-keys)
- [Validación](#-validación)
- [Subida de archivos](#-subida-de-archivos)
- [TableQuery](#-tablequery-listados-con-búsqueda-filtros-y-orden)
- [UI: componentes con Bootstrap 5 + @seip/bootstrap-material](#-ui-componentes-con-bootstrap-5--seipbootstrap-material)
- [Métricas del servidor](#-métricas-del-servidor)
- [Panel de Administración](#-panel-de-administración-cli--roles--datatable)
- [Generador de CRUD (make:crud)](#-generador-de-crud-makecrud)
- [Go Route Handlers (route.go)](#-go-route-handlers-routego-en-nextjs-165)
- [Cola de trabajos (Queue)](#-cola-de-trabajos-queue)
- [I18n multilenguaje](#-i18n-multilenguaje)
- [SSE en Node.js](#-sse-en-nodejs)
- [Health Checks](#-health-checks)
- [Backups de base de datos](#-backups-de-base-de-datos)
- [IA](#-ia-con-anti-fuga-de-tokens)
- [SEO](#-seo-sitemap-y-robots)
- [WebSocket](#-websocket)
- [Cron](#-cron-tareas-programadas)
- [Mailer](#-mailer-smtp-y-resend)
- [Config y modo desktop](#-config-y-modo-desktop)
- [CLI](#-cli)
- [Despliegue en VPS](#-despliegue-en-vps-pm2--nginx)
- [Aplicación de escritorio](#-aplicación-de-escritorio-electron)
- [Next.js 16: compatibilidad y solución de problemas](#-nextjs-16-compatibilidad-y-solución-de-problemas)
- [Novedades 0.3.0](#-novedades-030)
- [Novedades 0.2.0](#-novedades-020)
- [Novedades 0.1.0](#-novedades-010)
- [Novedades 0.0.6](#-novedades-006)
- [Novedades 0.0.5](#-novedades-005)
- [Novedades 0.0.4](#-novedades-004)

---

## ✅ Requisitos

| | Versión | Notas |
| --- | --- | --- |
| Node.js | **22.13+** (recomendado 22 LTS o 24) | `node:sqlite` nativo sin flags. Con Node < 22.13 instala `better-sqlite3`. |
| Next.js | **16.x** (probado con 16.4.6, Turbopack) | También funciona con 15.x. Usa la versión parcheada más reciente. |
| React | 19 | La que trae Next 16. |
| Bootstrap + Material | **Bootstrap 5.3 + `@seip/bootstrap-material`** | Solo si usas los componentes de `make:ui` / templates (`auth`, `admin`, `crud`). |
| Electron | **35+** (el scaffold usa 45) | Solo para desktop. Necesario para tener `node:sqlite`. |

> Mantén Next.js actualizado dentro de la línea 16.x: las versiones nuevas incluyen parches de
> seguridad. Este paquete no fija la versión de Next (no es dependencia), así que actualizar
> Next no requiere actualizar `@seip/nextjs`.

---

## 📦 Instalación

```bash
npm install @seip/nextjs
```

Dependencias **opcionales** (son `peerDependencies` opcionales: instala solo lo que uses):

```bash
npm install bootstrap @seip/bootstrap-material @fontsource/roboto material-icons   # UI Material Design sobre Bootstrap 5.3
npm install pg               # PostgreSQL
npm install mysql2           # MySQL / MariaDB
npm install better-sqlite3   # SQLite en Node < 22.13 (en Node 22.13+ se usa node:sqlite nativo)
npm install ws               # Servidor WebSocket
npm install multer           # Solo para Upload.disk() / Upload.storage() (Express)
npm install bcrypt           # Solo para verificar hashes bcrypt existentes
```

Para inicializar un proyecto en un solo paso (en una carpeta vacía o en un proyecto de `create-next-app`):

```bash
npx seip init                           # Interactivo: pregunta nombre, puerto, src/, UI Kit, Auth, Admin, SEO, Electron, guías IA e instalación
npx seip init --auth --admin --agents   # Sin preguntas: solo lo indicado por flags
npx seip init --yes                     # Sin preguntas, valores por defecto (solo UI Kit)
```

Si la carpeta todavía no es un proyecto Next.js (por ejemplo, solo hiciste `npm i @seip/nextjs`),
`init` agrega los scripts `dev`, `build` y `start` al `package.json`, crea `jsconfig.json` (alias `@/*`),
`app/layout.js` y `app/page.js`, e instala `next`, `react` y `react-dom`. En un proyecto existente solo
agrega los scripts que falten: nunca reemplaza los tuyos.

Lo que **no** necesita nada extra: SQLite (Node 22.13+), hash `scrypt`, Auth, RateLimit,
Validator, Upload con Server Actions, IA (usa `fetch`), SEO y los componentes UI.

### Next.js 16 y Turbopack: no hace falta configurar nada

Desde la 0.0.4 los paquetes opcionales se cargan en tiempo de ejecución sin que Turbopack intente
resolverlos al compilar. El build funciona aunque `bcrypt`, `pg`, `mysql2`, `multer`, `ws` o
`better-sqlite3` **no** estén instalados.

> **Si vienes de la 0.0.3:** quita `serverExternalPackages: ["@seip/nextjs"]` de tu `next.config`.
> Con el paquete como externo, `next/headers` no comparte el contexto de la request y
> `Auth.login()` no puede escribir la cookie. También puedes quitar el `cookieStore: await cookies()`
> que pasabas para esquivar eso (dejarlo no rompe nada) y la normalización manual de filas de SQLite.

### `output: "standalone"` con un driver opcional

Como el import de los opcionales es dinámico, Next.js no los detecta al armar `.next/standalone` y
no los copia. Si usas `pg`, `mysql2`, `bcrypt`, etc. con `output: "standalone"` (VPS con standalone
o Desktop), impórtalo tú y regístralo **una vez**:

```javascript
// src/lib/db.js
import pg from "pg";                              // Next lo detecta y lo copia a standalone
import { registerModule } from "@seip/nextjs";

registerModule("pg", pg);
// MySQL:  import * as mysql from "mysql2/promise"; registerModule("mysql2/promise", mysql);
// bcrypt: import bcrypt from "bcrypt";             registerModule("bcrypt", bcrypt);
```

`registerModule` acepta: `pg`, `mysql2/promise`, `better-sqlite3`, `bcrypt`, `multer`, `ws`.
Importa ese archivo desde donde uses la base de datos (o desde `instrumentation.js`).

### Imports por subruta

En `proxy.js` importa por subruta (`@seip/nextjs/auth`, `@seip/nextjs/ratelimit`): así no se
cargan módulos que no usas. Los drivers de base de datos se cargan recién en la primera consulta.

```javascript
import { Auth } from "@seip/nextjs/auth";        // solo Auth
import { db } from "@seip/nextjs/database";      // solo la BD
import { Model, Auth, Validator } from "@seip/nextjs"; // todo junto (Server Actions, rutas)
```

---

## 🔧 Variables de entorno

El CLI carga `.env`, `.env.local`, `.env.$NODE_ENV` y `.env.$NODE_ENV.local` con la misma
prioridad que Next.js, así que `migrate` usa la misma base que tu app.

```bash
# .env
APP_NAME=mi-app
APP_URL=https://midominio.com
JWT_SECRET=una-cadena-aleatoria-de-al-menos-32-caracteres   # openssl rand -hex 32

# Base de datos (elige una)
DB_TYPE=sqlite                    # sqlite | postgres | mysql (alias: pg, postgresql, mariadb)
DB_FILE=database/app.db           # SQLite
# DATABASE_URL=postgres://user:pass@127.0.0.1:5432/mi_db
# DATABASE_URL=mysql://user:pass@127.0.0.1:3306/mi_db
# DATABASE_URL=sqlite://database/app.db?busy_timeout=5000&journal_mode=WAL&synchronous=NORMAL
```

| Variable | Usado por | Descripción |
| --- | --- | --- |
| `JWT_SECRET` | Auth, WS | **Obligatoria** para Auth. Mínimo 32 caracteres en producción. No hay valor por defecto. |
| `DB_TYPE` | Database | `sqlite` (por defecto), `postgres`, `mysql`. Se deduce de `DATABASE_URL` si falta. |
| `DATABASE_URL` | Database | URL de conexión. Para SQLite acepta `busy_timeout`, `journal_mode`, `synchronous`. |
| `DB_FILE` | Database | Archivo SQLite (por defecto `database/app.db`, relativo a `APP_DIR` o a userData en desktop). |
| `DB_HOST` `DB_PORT` `DB_USER` `DB_PASSWORD` `DB_NAME` | Database | Alternativa a `DATABASE_URL` para Postgres/MySQL. |
| `APP_NAME` / `TITLE` | Config, Desktop | Nombre de la app (carpeta de datos en desktop, PM2). |
| `APP_URL` | Seo, Config | URL pública para sitemap/robots. |
| `APP_DIR` | Config | Raíz del proyecto (con standalone, para que la BD y uploads no queden en `.next`). |
| `USER_DATA_PATH` | Config | Carpeta escribible para BD/uploads/logs (desktop la define sola). |
| `DESKTOP_MODE` | Config | `true` activa el modo desktop (cookies sin `Secure`, datos en userData). |
| `AUTH_REVOCATION_FILE` | Auth | Archivo de sesiones revocadas. `false` = solo memoria. |
| `TRUSTED_PROXIES` | RateLimit | Cantidad de proxies delante de Next (nginx = 1, por defecto). |
| `DEEPSEEK_API_KEY` `OPENAI_API_KEY` `ANTHROPIC_API_KEY` `GEMINI_API_KEY` | IA | Claves de cada proveedor. |
| `DEEPSEEK_MODEL` `OPENAI_MODEL` `ANTHROPIC_MODEL` `GEMINI_MODEL` | IA | Modelo por defecto de cada proveedor. |
| `AI_TIMEOUT_MS` | IA | Timeout por llamada (30000 por defecto). |
| `WS_PORT` `WS_HOST` `WS_ALLOWED_ORIGINS` | WebSocket | Puerto, host y orígenes permitidos. |
| `MAIL_TRANSPORT` `SMTP_HOST` `SMTP_PORT` `SMTP_SECURE` `SMTP_USER` `SMTP_PASS` `SMTP_FROM` | Mailer | Configuración SMTP (`smtp`, `resend`, `memory`, `console`). |
| `RESEND_API_KEY` | Mailer | API Key de Resend cuando usas `transport: "resend"`. |

---

## 🗄️ Base de datos

`db` es un **singleton** guardado en `globalThis`: el Fast Refresh de Next no abre conexiones nuevas
ni bloquea SQLite. Se inicializa solo en la primera consulta.

```javascript
import { db } from "@seip/nextjs/database";

// SELECT → array de objetos planos (seguros para pasar a Client Components)
const users = await db.query("SELECT id, name FROM users WHERE role = ?", ["admin"]);

// Una sola fila (o null)
const user = await db.query("SELECT * FROM users WHERE id = ?", [id], { return_row: true });
// atajo: await db.query(sql, params, "return_row")

// INSERT → id insertado · UPDATE/DELETE → filas afectadas
const newId = await db.query("INSERT INTO users (name, email) VALUES (?, ?)", ["Ana", "ana@x.com"]);
const changed = await db.query("UPDATE users SET name = ? WHERE id = ?", ["Ana M.", newId]);
```

- Usa siempre `?` como placeholder, también en Postgres (se convierte a `$1, $2…`).
- Los parámetros se normalizan por dialecto: `undefined → null`, booleanos → `1/0` en SQLite/MySQL,
  `Date` → ISO en SQLite, objetos/arrays → JSON.
- Si la consulta falla, se lanza el error y se loguea (usa `{ silent: true }` para no loguear).

### Paginación

```javascript
const { data, total, page, limit, totalPages } = await db.paginate(
  "SELECT * FROM orders WHERE user_id = ? ORDER BY created_at DESC",
  [userId],
  { page: 2, limit: 20, maxLimit: 100 } // maxLimit evita ?limit=1000000
);
```

Para listados con búsqueda, filtros y orden que vienen de la URL, usa [`TableQuery`](#-tablequery-listados-con-búsqueda-filtros-y-orden).

### Transacciones

Dentro del callback, tanto `tx.query()` como `db.query()` (y los modelos) corren en la transacción,
sobre la misma conexión. Si el callback lanza un error se hace `ROLLBACK`. Las transacciones
anidadas usan `SAVEPOINT`. En SQLite, las consultas de otras requests esperan a que la transacción
termine en vez de quedar incluidas en ella.

```javascript
await db.transaction(async (tx) => {
  const orderId = await tx.query("INSERT INTO orders (user_id, total) VALUES (?, ?)", [userId, total]);
  for (const item of items) {
    await tx.query("INSERT INTO order_items (order_id, product_id, qty) VALUES (?, ?, ?)", [orderId, item.id, item.qty]);
    const changed = await tx.query("UPDATE stock SET qty = qty - ? WHERE product_id = ? AND qty >= ?", [item.qty, item.id, item.qty]);
    if (changed === 0) throw new Error("Sin stock"); // → ROLLBACK de todo
  }
  return orderId;
});
```

### Varias bases de datos

```javascript
import { Database } from "@seip/nextjs/database";

export const analytics = new Database(10, 0, { DB_TYPE: "sqlite", DB_FILE: "database/analytics.db" });
// new Database(connectionLimit, queueLimit, config)
```

### Drivers

| `DB_TYPE` | Driver | Instalación |
| --- | --- | --- |
| `sqlite` | `node:sqlite` (Node 22.13+) → si no existe, `better-sqlite3` | nada / `npm i better-sqlite3` |
| `postgres` | `pg` (pool) | `npm i pg` |
| `mysql` | `mysql2/promise` (pool) | `npm i mysql2` |

SQLite se abre en modo WAL con `busy_timeout=5000` y `synchronous=NORMAL` (configurable por
`DATABASE_URL`). Node imprime un `ExperimentalWarning` de SQLite: es informativo.

En scripts propios, cierra las conexiones al terminar: `await Database.closeAll()`.

---

## 🧩 Modelos (ORM)

```bash
npx seip make:model Post   # crea src/models/post.js (o app/models, models)
```

```javascript
// src/models/user.js
import { Model } from "@seip/nextjs/model";

export default class User extends Model {
  static table = "users";
  static primaryKey = "id";
  static timestamps = true;   // created_at / updated_at automáticos
  static softDelete = true;   // delete() marca deleted_at en vez de borrar

  static schema = {
    id: { type: "int", primary: true, auto: true },
    name: { type: "string", length: 150, required: true, min: 2 },
    email: { type: "string", required: true, unique: true, email: true },
    password: { type: "string", hash: true, hidden: true, min: 8, password: true },
    role: { type: "string", default: "user", in: ["user", "admin"] },
    settings: { type: "json", nullable: true },
    active: { type: "boolean", default: true },
  };
}
```

```javascript
// src/models/post.js
import { Model } from "@seip/nextjs/model";

export default class Post extends Model {
  static table = "posts";
  static schema = {
    id: { type: "uuid", primary: true, auto: true },        // UUID generado al crear
    user_id: { type: "int", references: "users", onDelete: "CASCADE" },
    title: { type: "string", required: true, max: 200 },
    body: { type: "text" },
    published_at: { type: "datetime", nullable: true },
  };
}
```

**Tipos de columna:** `int`/`integer`, `bigint`, `float`/`double`/`decimal`, `string` (con `length`),
`text`, `boolean`/`bool`, `date`/`datetime`/`timestamp`, `json`, `uuid`.

**Opciones de columna:** `primary`, `auto`, `required`, `nullable`, `unique`, `length`, `default`,
`hash` (se hashea con scrypt al crear/actualizar), `hidden` (no se devuelve salvo `withHidden`),
`references` + `onDelete`, y cualquier regla de [`Validator`](#-validación) (`email`, `min`, `max`, `in`…),
que `Model.validator()` usa automáticamente.

### CRUD

```javascript
import User from "@/models/user";

const id = await User.create({ name: "Ana", email: "ana@x.com", password: "Secreta123" });
const user = await User.find(id);                          // por primary key
const admin = await User.first({ role: "admin" });         // primera coincidencia
const n = await User.update(id, { name: "Ana María" });    // filas afectadas
await User.delete(id);                                     // soft delete (softDelete = true)
await User.restore(id);                                    // deshace el soft delete
await User.delete(id, { force: true });                    // borrado real

const exists = await User.exists({ email: "ana@x.com" });
const total = await User.count({ active: true });
const u = await User.firstOrCreate({ email: "bob@x.com" }, { name: "Bob" });
const s = await User.updateOrCreate({ email: "bob@x.com" }, { name: "Roberto" });
```

### Consultas: `where`, orden, límites

```javascript
const users = await User.all({
  where: {
    role: "admin",                       // =
    id: [1, 2, 3],                       // IN
    age: { $gte: 18, $lt: 65 },          // >=, <
    email: { $like: "%@empresa.com" },   // LIKE
    deleted_at: null,                    // IS NULL
    status: { $in: ["a", "b"] },         // $in / $nin
    phone: { $notNull: true },           // IS NOT NULL ($null para IS NULL)
    name: { $ne: "test" },               // !=
  },
  order: "created_at DESC, name ASC",     // o ["created_at DESC", "name"]
  limit: 20,
  offset: 40,
  withDeleted: false,                     // incluir soft-deleted
  withHidden: false,                      // incluir columnas hidden
});

const page = await User.paginate({ page: 1, limit: 20, where: { role: "user" }, order: "name" });
```

### Query Builder fluido, hidratación y helpers en lote

```javascript
// Query Builder encadenable (mismas protecciones de identificadores y parámetros)
const activeAdmins = await User.query()
  .where("active", true)
  .whereIn("role", ["admin", "editor"])
  .orWhere("email", "like", "%@empresa.com")
  .orderBy("created_at", "DESC")
  .limit(20)
  .get();

const emails = await User.pluck("email", { active: true });
await User.createMany([{ name: "Ana", email: "ana@x.com" }, { name: "Luis", email: "luis@x.com" }]);
await User.increment(userId, "login_count", 1);
await User.decrement(productId, "stock", 2);
```

**Hidratación tipada (opt-in):** activa `static hydrate = true` en tu modelo para convertir columnas
`boolean` (`0/1 → true/false`) y `json` (parseo automático) al leer filas, manteniendo objetos planos
serializables en React Server Components. Usa `static hydrate = "dates"` si también quieres instancias
`Date` en columnas `date`/`datetime`/`timestamp`.

Las columnas se validan como identificadores y los valores van como parámetros. Una condición con
`undefined` o un operador desconocido **lanza error** (en vez de ignorarse y convertir un `DELETE`
filtrado en uno masivo). `delete()`/`update()` sin condiciones también lanzan error.

### Relaciones

```javascript
// Usuario con sus posts (posts.user_id se detecta por `references` o por convención <singular>_id)
const user = await User.find(1, { oneMany: Post });          // user.posts = [...]
const posts = await Post.all({ belongsTo: User });           // post.user = {...}
const full = await User.find(1, { oneMany: [Post, Comment] });

// Borrado en cascada (en una transacción)
await User.delete(1, { cascade: [Post, Comment] });
```

### Caché de Next.js

Cada `create`, `update`, `delete` y `restore` llama a `revalidateTag(Model.table)`. Si cacheas
lecturas con ese tag, se invalidan solas:

```javascript
// Next 16 con cacheComponents: true
import { cacheTag } from "next/cache";
import User from "@/models/user";

export async function getUsers() {
  "use cache";
  cacheTag(User.getCacheTag()); // "users"
  return User.all({ order: "name" });
}
```

### Uso en una Server Action

```javascript
// src/app/register/actions.js
"use server";
import { redirect } from "next/navigation";
import { Auth } from "@seip/nextjs/auth";
import User from "@/models/user";

export async function register(prevState, formData) {
  const result = await User.validator("create", "es").validate(formData);
  if (!result.success) return { errors: result.errors, values: result.raw };

  if (await User.exists({ email: result.data.email })) {
    return { errors: [{ field: "email", message: "Ese email ya está registrado" }] };
  }

  // result.data solo trae campos del schema: un "role" inyectado en el form se descarta.
  const id = await User.create(result.data); // el password se hashea solo
  await Auth.login({ id, role: "user" });
  redirect("/dashboard");
}
```

---

## 🔁 Migraciones y seeds

```bash
npx seip make:migration          # compara src/models con la BD y genera database/migrations/<fecha>_<nombre>.sql
npx seip make:migration add_role # con nombre
npx seip migrate                 # ejecuta pendientes (en transacción, por lotes)
npx seip migrate:status          # historial (incluye migraciones huérfanas)
npx seip migrate:rollback        # revierte el último lote (exige sección Down)

npx seip make:seed users         # crea database/seeds/users.sql
npx seip seed                    # ejecuta seeds pendientes (con tracking)
npx seip seed --force            # re-ejecuta todos
```

Una migración SQL tiene secciones `Up` y `Down`:

```sql
-- Up
CREATE TABLE posts (id INTEGER PRIMARY KEY AUTOINCREMENT, title VARCHAR(200) NOT NULL);

-- Down
DROP TABLE posts;
```

Migraciones en JS (`.js`/`.mjs`), ejecutadas en la misma transacción:

```javascript
// database/migrations/20260101_backfill_slugs.mjs
export async function up(tx) {
  const posts = await tx.query("SELECT id, title FROM posts");
  for (const p of posts) {
    await tx.query("UPDATE posts SET slug = ? WHERE id = ?", [p.title.toLowerCase().replace(/\W+/g, "-"), p.id]);
  }
}
export async function down(tx) {
  await tx.query("UPDATE posts SET slug = NULL");
}
```

Las tablas se crean respetando dependencias (`references`). El historial se guarda en `_seip_migrations`.

---

## 🔐 Autenticación

> **Requisito:** `JWT_SECRET` (mínimo 32 caracteres en producción). No existe secreto por defecto:
> sin él, `Auth` lanza error al firmar y devuelve `null` al verificar. Es intencional.

El token es un JWT firmado con HMAC-SHA256 cuyo contenido va **cifrado** con AES-256-GCM: el
cliente no puede leer ni modificar el payload. Cada sesión tiene un `_sessionId` que se puede revocar.

### 1. Proteger rutas en `proxy.js`

```javascript
// src/proxy.js (Next 16; en Next 15 se llama middleware.js)
import { Auth } from "@seip/nextjs/auth";
import { RateLimit } from "@seip/nextjs/ratelimit";

export async function proxy(request) {
  const rl = RateLimit.check(request, { max: 100, windowMs: 60_000 });
  if (rl.exceeded) return rl.response;

  return (
    (await Auth.handleProxy(request, {
      protectedRoutes: ["/dashboard", "/admin/*", "/api/private/*"],
      guestOnlyRoutes: ["/login", "/register"],
      redirectToLogin: "/login",          // agrega ?from=<ruta original>
      redirectToDashboard: "/dashboard",
    })) ?? undefined
  );
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
```

- `"/admin"` protege `/admin` y todo lo que cuelga de ahí; `"/admin/*"` es equivalente; `"/"` solo la home.
- Para rutas `/api/*` protegidas responde `401` JSON en vez de redirigir.
- El token se lee de la cookie `auth` o de `Authorization: Bearer <token>`.

### 2. Login y logout (Server Actions)

```javascript
// src/app/login/actions.js
"use server";
import { redirect } from "next/navigation";
import { Auth } from "@seip/nextjs/auth";
import { Hash } from "@seip/nextjs/hash";
import { RateLimit } from "@seip/nextjs/ratelimit";
import { headers } from "next/headers";
import User from "@/models/user";

export async function login(prevState, formData) {
  const rl = RateLimit.check({ headers: await headers() }, { max: 5, windowMs: 60_000, prefix: "login" });
  if (rl.exceeded) return { error: "Demasiados intentos, espera un minuto." };

  const user = await User.first({ email: formData.get("email") }, { withHidden: true });
  if (!user || !(await Hash.verify(formData.get("password"), user.password))) {
    return { error: "Credenciales inválidas" };
  }

  const { cookieSet } = await Auth.login({ id: user.id, role: user.role }, { expiresIn: "7d" });
  if (!cookieSet) return { error: "No se pudo iniciar sesión" };
  redirect(formData.get("from") || "/dashboard");
}

export async function logout() {
  await Auth.logout(); // revoca la sesión en el servidor y borra la cookie
  redirect("/login");
}
```

`Auth.login(data, options)`:

| Opción | Por defecto | |
| --- | --- | --- |
| `expiresIn` | `"7d"` | Segundos o `"15m"`, `"12h"`, `"7d"`, `"2w"`. Un formato inválido lanza error. |
| `cookieKey` | `"auth"` | Nombre de la cookie. |
| `cookieStore` | `cookies()` de `next/headers` | Pásalo solo si quieres usar otro store. |
| `secret` | `JWT_SECRET` | |
| `scope` | — | Firma la sesión para un área de login (`"user"`, `"admin"`…). `Auth.user`, `requireAuth`, `requireRole`, `handleProxy`, `safeAction` y `apiHandler` aceptan la misma opción `scope` y rechazan tokens de otra área, aunque compartan `JWT_SECRET`. Sin `scope` no se comprueba nada. |

Devuelve `{ token, cookie, cookieSet }`. La cookie es `httpOnly`, `sameSite=lax` y `secure` en
producción (salvo en desktop, que corre en `http://127.0.0.1`).

> `cookies().set()` solo funciona en **Server Actions y Route Handlers**. Si `login`/`logout` no
> pueden escribir la cookie (por ejemplo desde un Server Component), avisan con `console.warn` y
> `login()` devuelve `cookieSet: false`; `logout()` devuelve `false`.

### 3. Usuario actual

```javascript
// Server Component, Server Action o Route Handler
import { Auth } from "@seip/nextjs/auth";

const user = await Auth.user();          // lee cookie o Bearer de la request actual; null si no hay sesión
const user2 = await Auth.user(request);  // pasando el Request (Route Handler)
```

```javascript
// src/app/api/me/route.js — sirve para navegador (cookie) y apps/API (Bearer)
import { Auth } from "@seip/nextjs/auth";

export async function GET() {
  const user = await Auth.user();
  if (!user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  return Response.json({ user });
}
```

Para clientes de API (apps móviles, scripts), devuelve el `token` de `Auth.login()` en el body y
envíalo como `Authorization: Bearer <token>`.

**Con `cacheComponents: true`** no hace falta nada especial: `Auth.user()` lee `cookies()`/`headers()`
(eso marca la ruta como dinámica) y llama a `connection()` antes de verificar el token, así Next no
se queja del `Date.now()` de la expiración. Pon el componente que usa `Auth.user()` dentro de un
`<Suspense>` y no lo llames dentro de `"use cache"`. Si tienes tu propio `try/catch` alrededor,
deja pasar los errores internos de Next:

```javascript
import { Auth, isNextInternalError } from "@seip/nextjs/auth";

try {
  user = await Auth.user();
} catch (err) {
  if (isNextInternalError(err)) throw err; // o unstable_rethrow(err) de next/navigation
  // ...tu manejo de errores
}
```

### 4. Roles, permisos y `safeRedirect`

```javascript
import { Auth, AuthError } from "@seip/nextjs/auth";

// Protección contra Open Redirect al volver del login (?from=...)
const destino = Auth.safeRedirect(formData.get("from"), "/dashboard");
// "//evil.com", "/\\evil.com" o "javascript:..." → "/dashboard"

// Guards listos para Server Components, Server Actions y Route Handlers
const user = await Auth.requireAuth();                        // lanza AuthError(401) o redirige con { redirectTo: "/login" }
const admin = await Auth.requireRole(["admin", "superadmin"]); // lanza AuthError(403) si el rol no coincide

// Helpers puros de RBAC (soportan wildcards "*" y "posts:*")
Auth.hasRole(user, ["admin", "editor"]);
Auth.can(user, "posts:publish", {
  admin: ["*"],
  editor: ["posts:*"],
  user: ["posts:read"],
});
```

También puedes proteger rutas por rol directamente en `proxy.js` con `roleRoutes`:

```javascript
await Auth.handleProxy(request, {
  protectedRoutes: ["/dashboard"],
  roleRoutes: {
    "/admin": ["admin"],
    "/api/admin/*": ["admin"],
  },
  redirectToForbidden: "/403", // en /api/* responde 403 JSON
});
```

### Revocación de sesiones

`Auth.logout()` y `Auth.revoke(token)` invalidan el `_sessionId` aunque alguien conserve la cookie.
La lista se comparte entre `proxy.js` y las rutas, y en producción se guarda en
`database/.revoked-sessions.json` para sobrevivir a `pm2 restart`
(`AUTH_REVOCATION_FILE=<ruta>` para cambiarla, `AUTH_REVOCATION_FILE=false` para solo memoria).

API de bajo nivel: `Auth.generateToken(payload, secret, expiresIn)`, `Auth.verifyToken(token)`,
`Auth.encrypt(obj)` / `Auth.decrypt(str)`.

---

## 🛡️ 2FA / OTP (TOTP, códigos de recuperación y Email)

Cero dependencias externas: implementa **TOTP (RFC 6238)** para Google Authenticator / Authy,
generador de **código QR en SVG y terminal**, **códigos de recuperación de un solo uso** y
**OTP por email** vía `Mailer`.

### 1. TOTP y QR en SVG / terminal

```javascript
import { Otp } from "@seip/nextjs/otp";

// 1. Al activar 2FA en la cuenta del usuario
const secret = Otp.generateSecret(); // Base32 (20 bytes)
const uri = Otp.keyUri({ secret, account: user.email, issuer: "MiApp" });
const qrSvg = Otp.toSvg(uri, { size: 220 }); // <svg> listo para <img> o dangerouslySetInnerHTML
// En consola: console.log(Otp.toTerminal(uri));

// 2. Códigos de recuperación (muestra `codes` una vez; guarda `hashes` como JSON en BD)
const { codes, hashes } = Otp.generateRecoveryCodes(8);

// 3. Verificar código con protección anti-replay
const res = Otp.verify(inputCode, user.otp_secret, {
  window: 1,                     // ±30 segundos de tolerancia
  lastUsedStep: user.otp_last_step, // impide reusar el mismo código en la ventana
});
if (res.valid) {
  await User.update(user.id, { otp_last_step: res.step });
} else {
  // Alternativa: verificar si ingresó un código de recuperación
  const rec = Otp.verifyRecoveryCode(inputCode, user.otp_recovery_codes);
  if (rec.valid) {
    await User.update(user.id, { otp_recovery_codes: JSON.stringify(rec.remaining) });
  }
}
```

### 2. Flujo de login en 2 pasos con `Auth.createTwoFactorChallenge`

Un challenge token es rechazado automáticamente por `Auth.verifyToken()` y `proxy.js`, de modo que
nadie puede usarlo como cookie de sesión antes de completar el segundo factor:

```javascript
import { Auth } from "@seip/nextjs/auth";

// Paso 1 (tras verificar email + password):
const challengeToken = Auth.createTwoFactorChallenge({ id: user.id, role: user.role }, { expiresIn: "5m" });

// Paso 2 (tras verificar Otp.verify o Otp.verifyRecoveryCode):
const pending = Auth.verifyTwoFactorChallenge(challengeToken);
if (pending) {
  Auth.revoke(challengeToken); // invalida el challenge para que sea de un solo uso
  await Auth.login({ id: pending.id, role: pending.role }, { cookieStore: await cookies() });
}
```

### 3. Email OTP (opcional vía `Mailer`)

```javascript
import { Otp } from "@seip/nextjs/otp";

// Genera un código numérico de 6 dígitos (TTL 10m, máx 5 intentos) y lo envía con Mailer
await Otp.sendEmailCode({
  to: user.email,
  appName: "MiApp",
  ttlMs: 10 * 60 * 1000,
});

// En el endpoint de verificación:
const check = Otp.verifyEmailCode(user.email, codeFromUser);
// check.valid === true | false (reason: "missing" | "expired" | "attempts_exceeded" | "mismatch")
```

---

## 🔑 Hash de contraseñas

```javascript
import { Hash } from "@seip/nextjs/hash";

const hash = await Hash.make("Secreta123");          // $scrypt$N=16384,r=8,p=1$<salt>$<hash>
const ok = await Hash.verify("Secreta123", hash);     // comparación en tiempo constante

if (ok && Hash.needsRehash(user.password)) {          // migra hashes viejos (o bcrypt) a scrypt
  await User.update(user.id, { password: "Secreta123" });
}

await Hash.make("x", { driver: "bcrypt", rounds: 12 }); // requiere npm i bcrypt
```

`Hash.verify` reconoce hashes `bcrypt` (`$2a$`, `$2b$`, `$2y$`) si `bcrypt` está instalado, útil
para migrar usuarios desde Laravel u otros sistemas.

---

## 🚦 Rate limit

```javascript
import { RateLimit } from "@seip/nextjs/ratelimit";

// Route Handler
export async function POST(request) {
  const rl = RateLimit.check(request, { max: 10, windowMs: 60_000, prefix: "contacto" });
  if (rl.exceeded) return rl.response; // 429 con Retry-After
  // rl.remaining, rl.resetTime
}

// Server Action (no hay Request: pasa los headers)
import { headers } from "next/headers";
const rl = RateLimit.check({ headers: await headers() }, { max: 5, windowMs: 60_000, prefix: "login" });

// Por usuario en vez de por IP
RateLimit.check(request, { max: 100, keyGenerator: () => `user:${user.id}` });
```

- La IP se obtiene de `X-Real-IP` o de la entrada de `X-Forwarded-For` agregada por tu proxy de
  confianza; la primera entrada (que el cliente puede falsificar) no se usa. Con más de un proxy
  delante (Cloudflare + nginx) usa `TRUSTED_PROXIES=2`.
- Limitadores distintos no comparten contador; ponles `prefix`.
- Es en memoria por proceso: correcto con PM2 en 1 instancia (lo que genera `make:ecosystem`).
  En cluster, cada instancia cuenta por separado.

---

## ✔️ Validación

```javascript
import { Validator } from "@seip/nextjs/validate";

const v = new Validator(
  {
    name: { required: true, min: 2, max: 100, xss: true },
    email: { required: true, email: true },
    age: { number: true, min: 18, max: 120 },     // con number, min/max son valores
    role: { in: ["user", "admin"] },
    website: { url: true },
    birthday: { date: true },                      // ISO 8601
    password: { required: true, password: true },  // mayúscula, minúscula y número, 6+
    username: { alphanumeric: true, pattern: /^[a-z0-9_]+$/i },
    terms: { required: true, equals: "on", messages: { equals: "Debes aceptar los términos" } },
  },
  "es" // es | en | pt | br | fr
);

const result = await v.validate(formData); // FormData, objeto plano o Request (JSON / form)
// result.success, result.errors = [{ field, message }], result.message = [mensajes]
// result.data = solo campos declarados (anti mass-assignment), result.raw = input completo
```

**Reglas:** `required`, `min`, `max`, `email`, `number`, `alpha`, `alphanumeric`, `boolean`, `date`,
`url`, `in`, `equals`, `password`, `pattern`, `xss` (escapa HTML), y `messages` para personalizar.

Formulario completo con `useActionState` y los componentes UI:

```jsx
// src/app/register/form.jsx
"use client";
import { useActionState } from "react";
import { Input, Button, Alert, errorFor } from "@/ui";
import { register } from "./actions";

export function RegisterForm() {
  const [state, action, pending] = useActionState(register, null);
  return (
    <form action={action} className="space-y-4">
      {state?.errors?.length > 0 && <Alert tone="danger" title="Revisa los datos" />}
      <Input name="name" label="Nombre" defaultValue={state?.values?.name} error={errorFor(state?.errors, "name")} />
      <Input name="email" type="email" label="Email" defaultValue={state?.values?.email} error={errorFor(state?.errors, "email")} />
      <Input name="password" type="password" label="Contraseña" error={errorFor(state?.errors, "password")} />
      <Button type="submit" loading={pending} block>Crear cuenta</Button>
    </form>
  );
}
```

`escapeXss(str)` y `Validator.sanitizeObject(obj)` están disponibles para sanitizar a mano.

---

## 📁 Subida de archivos

> **Seguridad:** el destino se valida contra path traversal (carpetas solo con `a-z0-9_-`), el
> nombre guardado es un UUID y la extensión se deriva del MIME type. Extensiones ejecutables
> (`.html`, `.svg`, `.js`, `.php`…) se rechazan salvo `allowDangerousExtensions: true`.

```javascript
// Server Action
"use server";
import { Upload } from "@seip/nextjs/upload";

export async function uploadAvatar(formData) {
  try {
    const file = await Upload.save(formData.get("avatar"), {
      folder: "avatars",                       // public/avatars (o userData/avatars en desktop)
      maxSize: 2 * 1024 * 1024,
      allowedTypes: ["image/png", "image/jpeg", "image/webp"],
    });
    return { success: true, url: file.url };   // { filename, url, path, size, mimeType }
  } catch (err) {
    return { success: false, message: err.message };
  }
}

// Varios archivos
const saved = await Promise.all(formData.getAll("files").map((f) => Upload.save(f, { folder: "docs" })));
```

Con el componente [`FileUpload`](#fileupload) (drag & drop, previews) el form envía los archivos
tal cual a la Server Action.

> **Importante:** `next start` solo sirve lo que había en `public/` al hacer el build, así que lo
> subido en runtime da 404 si nadie más lo sirve. La config de `nginx:conf` ya lo sirve. Sin nginx
> (o en desktop), agrega esta ruta:
>
> ```javascript
> // src/app/uploads/[...path]/route.js
> import { Upload } from "@seip/nextjs/upload";
> export async function GET(request, { params }) {
>   // Pasar `request` habilita ETag (304) y HTTP Range (206/416) para video/audio/PDF
>   return Upload.serve((await params).path, { folder: "uploads", request });
> }
> ```
>
> También puedes validar magic bytes reales en `Upload.save(file, { verifyMagicBytes: true })` y borrar
> archivos de forma segura con `await Upload.delete(urlOrFilename, { folder: "uploads" })`.
>
> Los Server Actions rechazan bodies de más de 1 MB por defecto: sube
> `experimental.serverActions.bodySizeLimit` en `next.config` (por ejemplo `"10mb"`) o usa un
> Route Handler.

Con Express/otro servidor Node: `Upload.disk({ folder, maxSize, allowedTypes })` devuelve un
middleware de `multer` con las mismas protecciones.

---

## 📊 TableQuery: listados con búsqueda, filtros y orden

`TableQuery` lee de la URL `?q=&page=&limit=&sort=&dir=&f_<columna>=` y arma la consulta. Los
nombres de columna salen **siempre de tus listas permitidas**, nunca de la URL, y los valores van
como parámetros: no hay SQL injection aunque el usuario edite la URL. Es la contraparte de
servidor del componente [`DataTable`](#datatable) en `mode="url"`, pero sirve para cualquier listado.

```javascript
// src/app/admin/users/page.js (Server Component)
import { TableQuery } from "@seip/nextjs/table";
import User from "@/models/user";
import { UsersTable } from "./users-table";

export default async function UsersPage({ searchParams }) {
  const query = TableQuery.parse(await searchParams, {
    sortable: ["name", "email", "created_at"],
    filterable: ["role", "active"],
    defaultSort: "created_at",
    defaultDir: "desc",
    defaultLimit: 25,
    maxLimit: 100,
  });

  const result = await TableQuery.paginate(User, query, {
    searchable: ["name", "email"],   // búsqueda con OR entre estas columnas
    filterable: ["role", "active"],
  });
  // result = { data, total, page, limit, totalPages, query }

  return <UsersTable data={result.data} total={result.total} query={query} />;
}
```

### Cuántos registros muestra (valores por defecto)

| Opción de `parse` | Por defecto | Qué hace |
| --- | --- | --- |
| `defaultLimit` | **`10`** | Filas por página cuando la URL no trae `?limit=`. |
| `maxLimit` | **`100`** | Tope: `?limit=5000` se recorta a 100 (nadie puede volcar la tabla entera). |
| `defaultSort` | `null` (sin `ORDER BY`) | Columna de orden si la URL no trae `?sort=`. |
| `defaultDir` | `"asc"` | Dirección por defecto (`"asc"` / `"desc"`). |
| `sortable` / `filterable` | `[]` | Columnas permitidas para ordenar / filtrar. Lo que no esté aquí se ignora. |

Parámetros de URL que entiende:

| Parámetro | Ejemplo | Resultado |
| --- | --- | --- |
| `q` | `?q=ana` | Búsqueda (OR entre las columnas `searchable`), máx. 200 caracteres |
| `page` | `?page=3` | Página (mínimo 1) |
| `limit` | `?limit=25` | Filas por página (entre 1 y `maxLimit`) |
| `sort` + `dir` | `?sort=name&dir=desc` | Orden (solo columnas `sortable`) |
| `f_<columna>` | `?f_role=admin` | Filtro por igualdad (solo columnas `filterable`) |

Para mostrar 25 por página: `TableQuery.parse(params, { defaultLimit: 25 })`. En la `DataTable`
el selector de "Filas" cambia `?limit=`; mantén sus opciones (`pageSizeOptions`, por defecto
`[10, 25, 50, 100]`) por debajo de `maxLimit`, o el servidor las recortará.

### Más opciones

- Con un **Model**: usa su tabla y conexión, excluye soft-deleted y quita columnas `hidden`.
- Con un **nombre de tabla**: `TableQuery.paginate("orders", query, { db, searchable: [...] })`.
- Condición fija: `{ where: { sql: "tenant_id = ?", params: [tenantId] } }`.
- Columnas: `{ select: "id, name, email" }`.
- La búsqueda es insensible a mayúsculas (ILIKE en Postgres) y los `%`/`_` que escriba el usuario
  se tratan como texto.
- `TableQuery.build(query, options)` devuelve `{ sql, params }` si quieres ejecutar la consulta tú.

---

## 🎨 UI: componentes con Bootstrap 5 + `@seip/bootstrap-material`

Suite de componentes Material Design que se **copian a tu proyecto** (editables libremente): React 19 + **Bootstrap 5.3** + [`@seip/bootstrap-material`](https://github.com/seip25/bootstrap-material) (sin Tailwind CSS). Accesibles (teclado, ARIA, `<dialog>` nativo), responsive y con modo claro/oscuro vía `data-bs-theme` y `window.MDL`.

```bash
npx seip make:ui                        # todos los componentes en src/ui (o ui/ si no hay src/)
npx seip make:ui datatable toast modal  # solo algunos (copia sus dependencias)
npx seip make:ui --list                 # lista con descripción
npx seip make:ui --dir=components/ui    # otra carpeta
npx seip make:ui button --force         # reemplaza archivos existentes (si no, no los toca)
```

El comando:
1. Copia los componentes + `theme.css` + `utils.js` y genera `index.js` para importar todo junto.
2. Agrega las fuentes locales (`@fontsource/roboto` y `material-icons`), `@import "bootstrap/dist/css/bootstrap.min.css";`, `@import "@seip/bootstrap-material/css/min";` y `@import "../ui/theme.css";` a tu `globals.css`.
3. Avisa si falta instalar `bootstrap`, `@seip/bootstrap-material`, `@fontsource/roboto` o `material-icons`.

Iconos: usa Material Icons por nombre, `<span className="material-icons">home</span>` ([catálogo](https://fonts.google.com/icons?icon.set=Material+Icons)). Los componentes de `ui/` mantienen sus SVG internos para funcionar aunque copies uno suelto.

### Puesta en marcha

```bash
npm install bootstrap @seip/bootstrap-material @fontsource/roboto material-icons
npx seip make:ui
```

```css
/* src/app/globals.css */
/* Roboto + Material Icons desde node_modules: funcionan sin internet y en desktop */
@import "@fontsource/roboto/300.css";
@import "@fontsource/roboto/400.css";
@import "@fontsource/roboto/500.css";
@import "@fontsource/roboto/700.css";
@import "material-icons/iconfont/filled.css";
@import "bootstrap/dist/css/bootstrap.min.css";
@import "@seip/bootstrap-material/css/min";
@import "../ui/theme.css";
```

```jsx
// src/app/layout.js
import "./globals.css";
import { UIProvider } from "@/ui/provider";
import { THEME_INIT_SCRIPT } from "@/ui/theme-toggle";

export default function RootLayout({ children }) {
  return (
    <html lang="es" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body>
        <UIProvider>{children}</UIProvider> {/* toasts, snackbar, confirm y ripple MDL */}
      </body>
    </html>
  );
}
```

```jsx
import { Button, Input, DataTable } from "@/ui";      // barrel
import { Button } from "@/ui/button";                 // o archivo por archivo
```

> **Estilo Material Design Lite incluido**: `<Input material />` activa textfields subrayados con etiqueta flotante (`.mdl-textfield`), `variant="link"` / `"link-accent"` renderizan botones flat en mayúsculas acentuados (`btn-flat-primary` / `btn-flat-accent`), `ConfirmProvider` usa acciones flat `CANCELAR` / `ACEPTAR`, y `.seip-appbar-accent` añade la línea inferior rosa (`--mdl-accent`) en headers `.mdl-appbar`.

El alias `@/*` viene en `create-next-app`. Si no lo tienes, usa rutas relativas o agrega en
`jsconfig.json`/`tsconfig.json`: `{ "compilerOptions": { "paths": { "@/*": ["./src/*"] } } }`.

### Componentes

| Componente | Archivo | Tipo | Incluye |
| --- | --- | --- | --- |
| [Button](#button) | `button.jsx` | server | `Button`, `buttonClasses()` |
| [Input / Textarea / Field](#input-textarea-select-checkbox-switch) | `input.jsx` | server | label, hint, error, íconos |
| [Select](#input-textarea-select-checkbox-switch) | `select.jsx` | server | `<select>` nativo con estilo |
| [Checkbox / Radio / Switch](#input-textarea-select-checkbox-switch) | `checkbox.jsx` | server | |
| [Card](#card-statcard-badge-alert) | `card.jsx` | server | `Card`, `CardHeader`, `CardBody`, `CardFooter`, `StatCard` |
| [Badge](#card-statcard-badge-alert) | `badge.jsx` | server | 6 tonos, `dot` |
| [Alert](#card-statcard-badge-alert) | `alert.jsx` | server | banner inline |
| [EmptyState](#emptystate-skeleton-spinner) | `empty-state.jsx` | server | |
| [Skeleton / Spinner](#emptystate-skeleton-spinner) | `skeleton.jsx`, `spinner.jsx` | server | para `loading.js` |
| [Tooltip](#tooltip-y-accordion) | `tooltip.jsx` | server | solo CSS |
| [Accordion](#tooltip-y-accordion) | `accordion.jsx` | server | `<details>` nativo, sin JS |
| [Toast / Snackbar](#toast-y-snackbar) | `toast.jsx` | client | `useToast`, `useSnackbar`, `toast()` global, `toast.promise` |
| [Modal / Confirm](#modal-y-confirm) | `modal.jsx` | client | `Modal`, `useDisclosure`, `useConfirm` |
| [Drawer](#drawer) | `drawer.jsx` | client | izquierda, derecha, arriba, bottom sheet |
| [Tabs](#tabs-y-dropdown) | `tabs.jsx` | client | navegación con flechas |
| [Dropdown](#tabs-y-dropdown) | `dropdown.jsx` | client | menú de acciones |
| [Pagination](#pagination) | `pagination.jsx` | client | callbacks o links |
| [DataTable](#datatable) | `datatable.jsx` | client | búsqueda, filtros, orden, paginación, selección, CSV, cards en móvil |
| [Carousel](#carousel) | `carousel.jsx` | client | scroll-snap, swipe, autoplay, dots |
| [FileUpload](#fileupload) | `file-upload.jsx` | client | drag & drop, previews, validación |
| ThemeToggle | `theme-toggle.jsx` | client | `ThemeToggle`, `useTheme`, `THEME_INIT_SCRIPT` anti-FOUC (`light`/`dark`/`system`) |
| Combobox | `combobox.jsx` | client | select buscable accesible con navegación por teclado |
| CommandPalette | `command.jsx` | client | paleta `Ctrl+K` / `Cmd+K` sobre `<dialog>` nativo con grupos y búsqueda |
| UIProvider | `provider.jsx` | client | Toast + Confirm |

**server** = sin hooks de estado: se pueden usar directo en Server Components y en
`<form action={serverAction}>`. **client** = llevan `"use client"`.

### Tema y modo oscuro

El tema por defecto usa una paleta monocromática estilo **shadcn/ui (Zinc)** en negros, blancos, grises neutros y bordes definidos (`#18181b` / `#fafafa`). Todos los colores salen de variables en `theme.css`, así que puedes cambiar la marca en un solo lugar:

```css
:root {
  --ui-primary: #0ea5e9;      /* color principal */
  --ui-primary-fg: #ffffff;   /* texto sobre el principal */
  --ui-radius: 0.375rem;      /* bordes */
}
.dark { --ui-primary: #38bdf8; }
```

Tokens disponibles como utilidades de Tailwind: `bg-surface`, `bg-surface-2`, `text-fg`,
`text-muted`, `border-border`, `bg-primary`, `text-primary-fg`, `text-danger`, `bg-success`,
`text-warning`, `text-info`, `ring-ring`, `rounded-ui` (con opacidad: `bg-primary/10`).

El modo oscuro sigue al sistema operativo. Para forzarlo: `<html className="dark">` o
`<html className="light">`, y la variante `dark:` de Tailwind funciona con la clase `.dark`.

`cn()` (en `utils.js`) une clases. Si quieres que las clases que pasas por `className` pisen a las
del componente cuando chocan (`px-4` vs `px-2`), instala `tailwind-merge` y devuelve `twMerge(...)`
desde `cn`.

### Button

```jsx
import Link from "next/link";
import { Button, buttonClasses } from "@/ui";

<Button>Guardar</Button>
<Button variant="outline" size="sm" leftIcon={<PlusIcon />}>Nuevo</Button>
<Button variant="danger" loading={pending}>Eliminar</Button>     {/* spinner + deshabilitado */}
<Button type="submit" block>Enviar</Button>                       {/* ancho completo */}
<Button size="icon" variant="ghost" aria-label="Cerrar">✕</Button>

{/* Links con estilo de botón (también en Server Components) */}
<Link href="/nuevo" className={buttonClasses({ variant: "secondary" })}>Crear</Link>
```

Variantes (requieren `@seip/bootstrap-material` 1.0.1+ para tonal, outlined y `flat-secondary`):

| Énfasis | Variantes |
|---|---|
| Alto (raised) | `primary`, `secondary`, `accent`, `light`, `dark` |
| Medio (tonal) | `tonal`, `tonal-secondary`, `tonal-accent` |
| Outlined | `outline`, `outline-primary`, `outline-secondary`, `outline-accent`, `outline-success`, `outline-warning`, `outline-danger`, `outline-info` |
| Bajo (flat) | `flat` / `ghost`, `flat-primary` / `link`, `flat-secondary`, `flat-accent` / `link-accent` |
| Semánticas | `success`, `warning`, `danger`, `info`, `danger-ghost`, `danger-outline` |

Usa `tonal` para acciones secundarias junto a un `primary` (p. ej. "Crear cuenta" en el login).
Tamaños: `xs`, `sm`, `md`, `lg`, `icon`, `icon-sm`, `fab`, `fab-mini`, `fab-plain`.

### Input, Textarea, Select, Checkbox, Switch

```jsx
import { Input, Textarea, Select, Checkbox, Radio, Switch, errorFor } from "@/ui";

<Input name="email" type="email" label="Email" required hint="No lo compartimos"
       error={errorFor(state?.errors, "email")} leftIcon={<MailIcon />} />
<Input name="q" size="sm" placeholder="Buscar…" />
<Textarea name="bio" label="Biografía" rows={5} />
<Select name="country" label="País" placeholder="Elegí uno"
        options={["Argentina", "Uruguay", { value: "cl", label: "Chile" }]} />
<Checkbox name="terms" label="Acepto los términos" description="Leé las condiciones" />
<Radio name="plan" value="pro" label="Pro" description="$10/mes" />
<Switch name="notifications" label="Notificaciones" defaultChecked />
```

- `error` acepta un string. `errorFor(errors, field)` lo saca del array de `Validator`
  (`[{ field, message }]`) o de un objeto `{ email: "..." }`.
- Con `error`, el control queda con `aria-invalid` y el mensaje enlazado por `aria-describedby`.
- `Field` envuelve cualquier control propio con label/hint/error.
- Todos aceptan `ref` y cualquier prop nativa (`defaultValue`, `onChange`, `disabled`…).

### Card, StatCard, Badge, Alert

```jsx
import { Card, CardHeader, CardBody, CardFooter, StatCard, Badge, Alert, Button } from "@/ui";

<Card>
  <CardHeader title="Pedido #1024" description="Hace 2 horas" action={<Badge tone="success" dot>Pagado</Badge>} />
  <CardBody>…</CardBody>
  <CardFooter><Button variant="outline">Ver detalle</Button></CardFooter>
</Card>

<div className="grid gap-4 sm:grid-cols-3">
  <StatCard label="Ventas" value="$12.400" delta="+8% vs mes anterior" trend="up" />
  <StatCard label="Reembolsos" value="$320" delta="-2%" trend="down" />
</div>

<Badge tone="warning">Pendiente</Badge>   {/* neutral | primary | success | warning | danger | info */}
<Alert tone="danger" title="No se pudo guardar">{state.message}</Alert>
```

### EmptyState, Skeleton, Spinner

```jsx
// src/app/dashboard/loading.js
import { Skeleton, SkeletonText } from "@/ui";
export default function Loading() {
  return <div className="space-y-4 p-6"><Skeleton className="h-8 w-1/3" /><SkeletonText lines={4} /></div>;
}

<EmptyState icon={<InboxIcon />} title="Sin pedidos" description="Cuando lleguen, aparecerán aquí."
            action={<Button>Crear pedido</Button>} />
<Spinner size="lg" />
```

### Tooltip y Accordion

```jsx
<Tooltip content="Eliminar" side="bottom"><Button size="icon" aria-label="Eliminar">🗑</Button></Tooltip>

{/* Mismo `name` = solo uno abierto a la vez */}
<Accordion name="faq" items={[
  { title: "¿Hacen envíos?", content: "Sí, a todo el país.", defaultOpen: true },
  { title: "¿Medios de pago?", content: "Tarjeta y transferencia." },
]} />
```

### Toast y Snackbar

```jsx
"use client";
import { useToast, useSnackbar } from "@/ui";

const toast = useToast();
toast("Mensaje simple");
toast.success("Guardado", { description: "Los cambios se aplicaron." });
toast.error("No se pudo guardar");
toast.warning("Tu sesión vence pronto", { duration: 8000 });
toast.info("Hay una nueva versión", { action: { label: "Recargar", onClick: () => location.reload() } });

// Estado de una promesa (loading → success / error en el mismo toast)
await toast.promise(saveOrder(data), {
  loading: "Guardando…",
  success: (order) => `Pedido #${order.id} creado`,
  error: (err) => err.message,
});

// Resultado de una Server Action: { success, message } o { errors } de Validator
toast.fromResult(await updateProfile(formData), "Perfil actualizado");

// Snackbar: un solo mensaje abajo, con acción (típico "Deshacer")
const snackbar = useSnackbar();
snackbar.show("Mensaje archivado", { action: { label: "Deshacer", onClick: unarchive }, duration: 6000 });
```

Fuera de componentes (cualquier módulo de cliente): `import { toast } from "@/ui/toast"; toast.success("Hola")`.
`<UIProvider toastPosition="top-center" toastDuration={5000}>` cambia posición
(`top-right`, `top-left`, `top-center`, `bottom-right`, `bottom-left`, `bottom-center`) y duración.
Los toasts se pausan al pasar el mouse.

### Modal y Confirm

```jsx
"use client";
import { Modal, Button, useDisclosure, useConfirm, useToast } from "@/ui";

export function EditUser({ user }) {
  const modal = useDisclosure();               // { open, onOpen, close, toggle }
  const confirm = useConfirm();
  const toast = useToast();

  async function remove() {
    const ok = await confirm({
      title: "¿Eliminar usuario?",
      description: "Esta acción no se puede deshacer.",
      confirmText: "Eliminar",
      danger: true,
    });
    if (ok) toast.fromResult(await deleteUser(user.id), "Usuario eliminado");
  }

  return (
    <>
      <Button onClick={modal.onOpen}>Editar</Button>
      <Button variant="danger" onClick={remove}>Eliminar</Button>
      <Modal
        open={modal.open}
        onClose={modal.close}
        title="Editar usuario"
        description={user.email}
        size="md"                                  // sm | md | lg | xl | full
        footer={<><Button variant="outline" onClick={modal.close}>Cancelar</Button><Button form="edit-user" type="submit">Guardar</Button></>}
      >
        <form id="edit-user" action={updateUser}>…</form>
      </Modal>
    </>
  );
}
```

Usa `<dialog>` nativo: foco atrapado, `Esc` para cerrar, clic en el fondo para cerrar
(`dismissible={false}` lo desactiva) y bloqueo del scroll de la página.

### Drawer

```jsx
<Drawer open={open} onClose={() => setOpen(false)} side="right" title="Filtros"
        footer={<Button onClick={apply}>Aplicar</Button>}>
  …
</Drawer>
{/* side: "right" | "left" | "top" | "bottom" (bottom sheet en móvil) */}
```

### Tabs y Dropdown

```jsx
<Tabs
  variant="underline"                // o "pills"
  defaultValue="perfil"              // o controlado: value + onChange
  tabs={[
    { id: "perfil", label: "Perfil", content: <Perfil /> },
    { id: "pagos", label: "Pagos", content: <Pagos />, badge: <Badge>3</Badge> },
    { id: "api", label: "API", disabled: true },
  ]}
/>

<Dropdown
  trigger={<Button variant="ghost" size="icon" aria-label="Acciones">⋯</Button>}
  align="end"
  items={[
    { type: "label", label: "Usuario" },
    { label: "Ver", href: `/users/${id}` },
    { label: "Editar", onClick: edit, shortcut: "E" },
    { type: "separator" },
    { label: "Eliminar", danger: true, onClick: remove },
  ]}
/>
```

### Pagination

```jsx
<Pagination page={page} totalPages={20} onPageChange={setPage} />
<Pagination page={page} totalPages={20} href={(p) => `?page=${p}`} />  {/* links: SEO y sin JS */}
<Pagination page={page} totalPages={20} onPageChange={setPage} compact /> {/* "3 / 20" */}
```

### DataTable

Tabla responsive: en escritorio es un `<table>` y en móvil cada fila se muestra como tarjeta
(sin scroll horizontal). Búsqueda con debounce, filtros por columna, orden, paginación, tamaño de
página, selección con acciones masivas, exportación CSV (compatible con Excel), skeleton de carga y
estado vacío.

**Modo cliente** (todos los datos en memoria; ideal hasta unos pocos miles de filas):

```jsx
"use client";
import { DataTable, Badge, Button, Dropdown } from "@/ui";

export function ProductsTable({ products }) {
  return (
    <DataTable
      data={products}
      rowKey="id"
      pageSize={25}
      pageSizeOptions={[10, 25, 50]}
      selectable
      bulkActions={(rows, clear) => (
        <Button size="xs" variant="danger" onClick={async () => { await removeMany(rows.map((r) => r.id)); clear(); }}>
          Eliminar {rows.length}
        </Button>
      )}
      exportable="productos"                 // botón "Exportar CSV" → productos.csv
      actions={<Button size="sm">Nuevo</Button>}
      onRowClick={(row) => router.push(`/products/${row.id}`)}
      columns={[
        { key: "name", header: "Producto", sortable: true, primary: true },        // primary = título de la tarjeta en móvil
        { key: "category", header: "Categoría", filter: { type: "select", options: "auto" } },
        { key: "sku", header: "SKU", filter: { type: "text" }, hideOnMobile: true },
        { key: "price", header: "Precio", sortable: true, align: "right",
          render: (row) => `$${row.price.toFixed(2)}`, exportValue: (row) => row.price },
        { key: "stock", header: "Estado",
          accessor: (row) => (row.stock > 0 ? "En stock" : "Agotado"),                   // valor calculado (busca/filtra/ordena por él)
          filter: { type: "select", options: ["En stock", "Agotado"] },
          render: (row, value) => <Badge tone={row.stock > 0 ? "success" : "danger"} dot>{value}</Badge> },
        { key: "actions", header: "", searchable: false, export: false,
          render: (row) => <Dropdown trigger={<Button size="icon-sm" variant="ghost">⋯</Button>} items={[{ label: "Editar", href: `/products/${row.id}/edit` }]} /> },
      ]}
    />
  );
}
```

**Modo URL** (datos paginados en el servidor; para tablas grandes). El estado vive en la URL,
así que los links se pueden compartir, el botón "atrás" funciona y la primera carga viene
renderizada del servidor. Del lado del servidor se usa [`TableQuery`](#-tablequery-listados-con-búsqueda-filtros-y-orden):

```jsx
// src/app/admin/users/users-table.jsx
"use client";
import { DataTable, Badge } from "@/ui";

export function UsersTable({ data, total, query }) {
  return (
    <DataTable
      mode="url"
      data={data}
      total={total}
      query={query}            // estado inicial (de TableQuery.parse)
      columns={[
        { key: "name", header: "Nombre", sortable: true, primary: true },
        { key: "email", header: "Email", sortable: true },
        { key: "role", header: "Rol", filter: { type: "select", options: ["admin", "user"] },
          render: (r) => <Badge tone={r.role === "admin" ? "primary" : "neutral"}>{r.role}</Badge> },
        { key: "created_at", header: "Alta", sortable: true, render: (r) => new Date(r.created_at).toLocaleDateString("es") },
      ]}
    />
  );
}
```

La página (Server Component) es el ejemplo de la sección TableQuery. Las columnas `sortable` y
con `filter` de la tabla deben estar en `sortable`/`filterable` de `TableQuery.parse`.

#### Acciones por fila (ver, editar, eliminar…)

Con `rowActions` cada fila tiene sus botones o links. En escritorio van en una última columna;
en móvil, al pie de cada tarjeta. Cada acción es un **link** (`href`) o un **botón** (`onClick`),
y el `onClick` puede ser una Server Action:

```jsx
// src/app/admin/users/actions.js
"use server";
import { Auth } from "@seip/nextjs/auth";
import User from "@/models/user";

async function requireAdmin() {
  const user = await Auth.user();
  if (user?.role !== "admin") throw new Error("No autorizado"); // las Server Actions son endpoints públicos: valida siempre
}

export async function deleteUser(id) {
  await requireAdmin();
  const n = await User.delete(id);
  return n ? { success: true, message: "Usuario eliminado" } : { success: false, message: "No existe" };
}

export async function toggleActive(id) {
  await requireAdmin();
  await User.update(id, { active: false });
  return { success: true, message: "Usuario desactivado" };
}
```

```jsx
// src/app/admin/users/users-table.jsx
"use client";
import { DataTable } from "@/ui";
import { deleteUser, toggleActive } from "./actions";

// Las columnas se definen en el archivo de cliente: llevan funciones (render) que no se pueden
// pasar como props desde un Server Component.
const columns = [
  { key: "name", header: "Nombre", sortable: true, primary: true },
  { key: "email", header: "Email", sortable: true },
  { key: "role", header: "Rol", filter: { type: "select", options: ["admin", "user"] } },
];

export function UsersTable({ data, total, query }) {
  return (
    <DataTable
      mode="url"
      data={data}
      total={total}
      query={query}
      columns={columns}
      rowActions={[
        { label: "Ver", href: (row) => `/admin/users/${row.id}` },
        { label: "Editar", href: (row) => `/admin/users/${row.id}/edit` },
        {
          label: "Desactivar",
          onClick: (row) => toggleActive(row.id),            // Server Action → toast con su resultado
          hidden: (row) => !row.active,                       // no se muestra en usuarios inactivos
        },
        {
          label: "Eliminar",
          danger: true,
          confirm: (row) => ({ title: `¿Eliminar a ${row.name}?`, description: "No se puede deshacer." }),
          onClick: (row) => deleteUser(row.id),
          disabled: (row) => row.role === "admin",
        },
      ]}
      // rowActionsMode="auto"   → botones si hay hasta 3 acciones; con más, un menú "⋯"
    />
  );
}
```

Qué pasa al hacer clic en una acción con `onClick`:
1. Si tiene `confirm`, abre el diálogo de confirmación (`<UIProvider>`; sin provider usa `window.confirm`).
2. Muestra un spinner en ese botón mientras la promesa está pendiente.
3. Si la función devuelve `{ success, message }` o `{ errors }` (el formato de `Validator`),
   muestra el toast correspondiente. Con `successMessage: "..."` muestra ese texto si no devuelve nada.
   Si lanza un error, muestra `toast.error(err.message)`.
4. En modo `url`/`server` hace `router.refresh()` para traer los datos actualizados
   (desactívalo con `refresh: false`).

| Campo | Tipo | |
| --- | --- | --- |
| `label` | string | Texto (y `aria-label`). |
| `href` | `(row) => string` | Lo convierte en link (`next/link`). `target: "_blank"` opcional. |
| `onClick` | `(row) => any \| Promise` | Función o Server Action. |
| `icon` | ReactNode | Ícono antes del texto (o solo ícono con `rowActionsMode="icons"`). |
| `danger` | boolean | Estilo rojo (y botón rojo en el confirm). |
| `variant` | variante de `Button` | Por defecto `outline` (o `danger-ghost` si `danger`). |
| `confirm` | `true \| object \| (row) => object` | `{ title, description, confirmText, cancelText }`. |
| `successMessage` | string | Toast si `onClick` no devuelve un resultado. |
| `hidden` / `disabled` | `(row) => boolean` | Ocultar o deshabilitar por fila. |
| `refresh` | boolean | `router.refresh()` al terminar (por defecto `true` fuera del modo cliente). |

`rowActionsMode`: `"auto"` (por defecto), `"buttons"`, `"icons"` (botones solo con ícono y tooltip
nativo) o `"menu"` (todo dentro de un menú "⋯"). En móvil siempre se muestran como botones.

Si necesitas algo más libre, cualquier columna puede tener su propio `render` con `Button`,
`Dropdown` o links: `{ key: "acciones", header: "", searchable: false, export: false, render: (row) => … }`.

**Modo server** (controlado, para traer datos desde una API o Server Action):

```jsx
const [state, setState] = useState({ data: [], total: 0, loading: true });
<DataTable
  mode="server"
  data={state.data}
  total={state.total}
  loading={state.loading}
  onQueryChange={async (q) => {          // { page, limit, search, sort, dir, filters }
    setState((s) => ({ ...s, loading: true }));
    const res = await fetch(`/api/orders?${new URLSearchParams({ page: q.page, limit: q.limit, q: q.search })}`).then((r) => r.json());
    setState({ data: res.data, total: res.total, loading: false });
  }}
  columns={columns}
/>
```

Props por defecto: `pageSize={10}` (modo cliente; en modo `url` manda el `limit` del `query`),
`pageSizeOptions={[10, 25, 50, 100]}`, `searchable={true}`, `mode="client"`, `rowKey="id"`.

Otras props: `dense`, `striped`, `stickyHeader`, `caption`, `emptyState={<EmptyState …/>}`,
`onSelectionChange(rows)`, `searchable={false}` y `labels` para traducir textos:

```jsx
<DataTable labels={{ search: "Search…", all: "All", showing: (a, b, t) => `${a}–${b} of ${t}`, empty: "No results" }} … />
```

### Carousel

```jsx
<Carousel autoPlay={5000} loop slideClassName="basis-full sm:basis-1/2 lg:basis-1/3" gap="gap-4">
  {products.map((p) => <ProductCard key={p.id} product={p} />)}
</Carousel>
```

Usa scroll-snap nativo: swipe en táctil, trackpad, flechas del teclado, botones y puntos. El
autoplay se pausa al pasar el mouse o con foco. Props: `showArrows`, `showDots`, `label`.

### FileUpload

```jsx
<form action={uploadDocs}>
  <FileUpload
    name="files"
    label="Documentos"
    accept="image/*,.pdf"
    multiple
    maxFiles={5}
    maxSize={10 * 1024 * 1024}
    hint="PDF o imágenes, hasta 10 MB"
    error={errorFor(state?.errors, "files")}
    onFilesChange={(files) => console.log(files)}
  />
  <Button type="submit">Subir</Button>
</form>
```

Los archivos quedan en un `<input type="file" name="files">` real, así que la Server Action los
recibe con `formData.getAll("files")` y los guarda con [`Upload.save`](#-subida-de-archivos).
Las validaciones del componente son solo de UX: valida siempre en el servidor.

### Ejemplo: panel de administración

```jsx
// src/app/admin/page.js
import { StatCard, Card, CardHeader, CardBody } from "@/ui";
import { TableQuery } from "@seip/nextjs/table";
import Order from "@/models/order";
import { OrdersTable } from "./orders-table";

export default async function AdminPage({ searchParams }) {
  const query = TableQuery.parse(await searchParams, { sortable: ["created_at", "total"], filterable: ["status"], defaultSort: "created_at", defaultDir: "desc" });
  const [orders, pending] = await Promise.all([
    TableQuery.paginate(Order, query, { searchable: ["customer", "email"], filterable: ["status"] }),
    Order.count({ status: "pending" }),
  ]);
  return (
    <main className="container py-4 d-flex flex-column gap-4" style={{ maxWidth: "72rem" }}>
      <div className="row g-3">
        <div className="col-12 col-sm-4"><StatCard label="Pedidos" value={orders.total} /></div>
        <div className="col-12 col-sm-4"><StatCard label="Pendientes" value={pending} trend={pending > 10 ? "down" : undefined} delta={pending > 10 ? "Revisar" : undefined} /></div>
      </div>
      <Card>
        <CardHeader title="Pedidos" description="Busca por cliente o email" />
        <CardBody><OrdersTable data={orders.data} total={orders.total} query={query} /></CardBody>
      </Card>
    </main>
  );
}
```

---

## 📊 Métricas del servidor

```javascript
import { Metrics } from "@seip/nextjs/metrics";

const snapshot = await Metrics.collect({ includeDb: true });
// snapshot = {
//   timestamp,
//   cpu: { usagePercent, cores, model, loadAvg },
//   memory: { total, free, used, usedPercent },
//   disk: { path, total, used, free, available, usedPercent } | null,
//   process: { pid, runtime: "node", nodeVersion, uptimeSeconds, memory: { rss, heapUsed, heapTotal } },
//   host: { hostname, uptimeSeconds, platform, release },
//   database: { type, connected, latencyMs, sizeBytes }
// }

Metrics.formatBytes(snapshot.memory.used); // "1.4 GB"
```

Telemetría honesta sin dependencias: si el sistema operativo no expone algún contador (por ejemplo, disco), devuelve `null` en lugar de inventar números.

---

## 🎛️ Panel de Administración (CLI + Roles + DataTable)

Un solo comando copia los templates editables a `src/app/admin` (o `app/admin` si no usas `src/`), instala los componentes UI necesarios, crea la tabla propia `admins` y configura tu primer usuario administrador con **2FA TOTP activado por defecto**:

```bash
npx seip admin --user "admin@example.com" --password "password123"
```

Opciones del CLI:

```bash
npx seip admin --user "admin@example.com" --password "password123" --role superadmin --issuer "MiApp"
npx seip admin --user "viewer@example.com" --password "password123" --role viewer --no-2fa   # sin 2FA
npx seip admin --user "admin@example.com" --reset-2fa                                       # regenera QR y recovery codes
npx seip admin --force                                                                      # actualiza templates (guarda .bak)
```

Qué incluye el scaffold:
- **Modelo separado `Admin` (`admins`)** en `src/models/admin.js` (o `models/admin.js`): `email`, `password` (`hash: true, hidden: true`), `role`, `otp_secret`, `otp_enabled`, `otp_recovery_codes`, `otp_last_step`, `last_login_at`.
- **Auth por roles (`superadmin`, `admin`, `viewer`)** y **login en 2 pasos** (contraseña → TOTP 6 dígitos anti-replay o código de recuperación).
- **Dashboard de métricas y caché** en `/admin`: tarjetas `StatCard` + barras de uso de CPU, RAM, disco, proceso, latencia de BD y **purga de caché total o por tag** (`POST /api/admin/cache`). Por defecto hace polling a `/api/admin/metrics` (Node) cada 5s y cambia automáticamente a SSE en tiempo real si habilitas `/api/admin/metrics/stream` en Go.
- **Visor de modelos y fuentes custom solo lectura** en `/admin/models/[slug]` con `<DataTable mode="url">` responsive (búsqueda, filtros, orden y paginación en URL; sin exportación CSV).

Para sumar modelos o vistas/fuentes custom de solo lectura al menú lateral, edita `admin.config.js`:

```javascript
import { AdminKit } from "@seip/nextjs/admin";
import Admin from "@/models/admin";
import User from "@/models/user";
import Order from "@/models/order";

export const ADMIN_ROLES = ["superadmin", "admin", "viewer"];
export const ADMIN_COOKIE_KEY = "admin_auth"; // sesión propia, separada de /dashboard ("auth")
export const ADMIN_SCOPE = "admin";

export const adminRegistry = AdminKit.registerModels([
  Admin,
  User,
  { model: Order, label: "Pedidos", exclude: ["internal_notes"] },
  // También acepta fuentes custom solo lectura:
  // { slug: "auditoria", label: "Auditoría", columns: [{ key: "id" }, { key: "action", header: "Acción" }], query: async (q) => ({ data: [], total: 0 }) },
]);
```

`AdminKit.introspectModel()` oculta automáticamente columnas `hidden: true` y campos sensibles (`password`, `secret`, `otp_*`, `token`, `hash`).

Protege el panel desde `proxy.js`:

```javascript
import { Auth } from "@seip/nextjs/auth";

export async function proxy(request) {
  return Auth.handleProxy(request, {
    guestOnlyRoutes: ["/admin/login"],
    roleRoutes: {
      "/admin": ["superadmin", "admin", "viewer"],
      "/api/admin/*": ["superadmin", "admin", "viewer"],
    },
    redirectToLogin: "/admin/login",
    redirectToDashboard: "/admin",
    redirectToForbidden: "/admin/login",
    cookieKey: "admin_auth",
    scope: "admin",
  });
}
```

El panel usa su **propia sesión** (cookie `admin_auth`, scope `"admin"`) y `/dashboard` la suya (`auth`, scope `"user"`): un admin y un usuario con el mismo `id` nunca se confunden. `npx seip admin` revisa tu `proxy.js` y lo ajusta si usa la plantilla de `make:auth`; en proyectos creados con versiones anteriores, `npx seip admin --force` actualiza las plantillas.

---

## 🐹 Go Route Handlers (`route.go` en Next.js 16.5+)

Desde **Next.js 16.5**, el App Router permite definir API endpoints en Go (`app/api/**/route.go`, actualmente detrás de `experimental.goRoutes: true` con Turbopack y Go 1.24+). Next.js los compila en un único binario nativo junto al servidor Node.

### Cuándo conviene Go vs Node.js

| Caso de uso | Dónde | Motivo |
| --- | --- | --- |
| **SSE (Server-Sent Events)**, métricas en vivo, feeds/notificaciones | **Go (`route.go`)** | Cada conexión ocupa ~2 KB en una goroutine con `http.Flusher` y `<-r.Context().Done()` sin cargar el event loop de Node. |
| **Lectura directa / alta concurrencia** sobre tablas | **Go (`route.go`)** | Respuestas JSON paginadas rápidas usando `database/sql` sin overhead de GC. |
| **Webhooks de alto volumen / payloads pesados** | **Go (`route.go`)** | `http.MaxBytesReader` y verificación HMAC de cuerpo crudo a velocidad nativa. |
| **Server Actions, mutations ORM, `revalidateTag`, relaciones** | **Node.js** | `Model.create`/`update` y la invalidación de caché de React (`revalidateTag`) viven en Node. |

### Scaffold opcional con `npx seip make:go`

```bash
npx seip make:go                 # crea go.mod, internal/seip/* y /api/admin/metrics/stream/route.go
npx seip make:go sse eventos     # crea /api/eventos/route.go (SSE pub/sub con DefaultHub)
npx seip make:go model User      # crea /api/users/route.go (GET JSON paginado de solo lectura)
```

Qué incluye `internal/seip`:
- **`auth.go`**: verifica exactamente los mismos tokens cifrados de `@seip/nextjs` (`HMAC-SHA256` + `AES-256-GCM` sobre cookie `auth` o `Authorization: Bearer`), rechaza tokens `2fa_challenge`, y expone `VerifyRequest`, `HasRole`, `RequireAuth` y `RequireRole`.
- **`sse.go`**: `Stream(w, r)` con cabeceras SSE (`X-Accel-Buffering: no` para Nginx) + `DefaultHub` pub/sub en memoria compartido entre todos los `route.go`.
- **`metrics.go`**: métricas de sistema (`/proc` y `statfs` en Linux, runtime Go) compatibles con el componente `<MetricsDashboard />` del Panel Admin.

`npx seip make:go` activa Go Route Handlers en `next.config.*` automáticamente:

```javascript
export default {
  experimental: {
    goRoutes: true,
  },
};
```

---

## 🤖 IA con anti-fuga de tokens

```javascript
// src/app/api/chat/route.js
import { IA } from "@seip/nextjs/ia";

export async function POST(request) {
  const { message } = await request.json();

  const result = await IA.processChat({
    message,
    request,                     // la IP se obtiene de forma segura para las cuotas
    provider: "deepseek",        // "openai" | "claude" | "gemini"
    systemPrompt: "Eres el asistente de soporte de ACME. Responde breve y en español.",
    limitPerMinute: 6,
    limitPerDay: 30,
    cache: true,                 // misma pregunta → respuesta desde caché, sin gastar tokens
    maxMessageLength: 2000,      // más largo → 413
    options: { model: "deepseek-chat", max_tokens: 500, temperature: 0.3, timeoutMs: 20_000 },
    onLog: async ({ question, response, ip, cached, durationMs }) => {
      // await db.query("INSERT INTO chat_log ...")
    },
  });

  return Response.json(result.data, { status: result.statusCode });
  // 200 { response, cached } · 429 { error, retryAfter } · 400 / 413 { error }
  // Si el proveedor falla o no responde, devuelve 200 con options.defaultResponse (nunca expone el error).
}
```

- El mensaje del usuario va solo como mensaje `user`, nunca dentro del system prompt.
- La caché distingue proveedor, modelo y system prompt (`IA.cacheKey()`). Para compartirla entre
  procesos, pasa `cache: { get, set }` (por ejemplo sobre Redis o la base de datos).
- `systemPrompt` puede ser una función `async (pregunta) => string` para armarlo con datos (RAG simple).
- Llamadas directas: `IA.callDeepSeek(system, user, options)`, `callOpenAI`, `callClaude`, `callGemini`.

---

## 🔎 SEO: sitemap y robots

```javascript
// src/app/sitemap.js
import { Seo } from "@seip/nextjs/seo";
import Post from "@/models/post";

export default async function sitemap() {
  Seo.clear();
  Seo.discoverRoutes().forEach((r) => Seo.registerRoute(r)); // rutas estáticas de app/ (las privadas se descartan)
  Seo.registerRoute("/precios", ["es", "en"]);  // → /es/precios y /en/precios
  for (const p of await Post.all({ where: { published_at: { $notNull: true } } })) {
    Seo.registerRoute(`/blog/${p.slug}`);
  }
  return Seo.toNextSitemap();                   // usa APP_URL
}
```

```javascript
// src/app/robots.js
import { Seo } from "@seip/nextjs/seo";
export default function robots() {
  Seo.disallow(["/checkout", "/cuenta/*"]);     // se suman a /api, /dashboard, /admin, /login…
  return Seo.toNextRobots();
}
```

Sin Next (o para generar archivos estáticos): `npx seip make:seo` escribe `public/sitemap.xml` y
`public/robots.txt`.

---

## 🔌 WebSocket

```javascript
// server/ws.js  (make:ecosystem lo detecta y crea la app "<nombre>-ws" en PM2)
import { WebSocketManager } from "@seip/nextjs/ws";

const wsm = new WebSocketManager({
  port: Number(process.env.WS_PORT) || 3001,  // escucha en 127.0.0.1; nginx publica /ws
  auth: true,                                 // token en ?token=, Bearer o cookie "auth"
  allowedOrigins: ["https://midominio.com"],
});

wsm.onConnection((ws) => {
  ws.join(`user:${ws.user.id}`);
  ws.on("message", (raw) => { /* ... */ });
});

wsm.broadcast({ type: "notification", text: "Hola" }, "user:42"); // solo a esa sala
wsm.broadcast({ type: "deploy" });                                  // a todos
```

En el navegador: `new WebSocket("wss://midominio.com/ws")` (la cookie `auth` se envía sola en el
mismo dominio). Desde el CLI: `npx seip ws:start 3001 --auth`.

---

## ⚡ Server Actions y Route Handlers

```javascript
// src/app/posts/actions.js
"use server";
import { safeAction, HttpError } from "@seip/nextjs/action";
import Post from "@/models/post";

export const createPost = safeAction(
  {
    auth: true,
    roles: ["admin", "editor"],
    schema: { title: { required: true, trim: true, min: 3, max: 160 } },
    rateLimit: { max: 20, windowMs: 60_000, prefix: "create-post" },
    revalidatePaths: ["/posts"],
  },
  async ({ data, user }) => {
    if (await Post.exists({ title: data.title })) {
      throw new HttpError(409, "Ya existe una publicación con ese título");
    }
    return { id: await Post.create({ ...data, user_id: user.id }) };
  }
);
```

```javascript
// src/app/api/posts/[id]/route.js
import { apiHandler, HttpError } from "@seip/nextjs/action";
import Post from "@/models/post";

export const PATCH = apiHandler(
  {
    auth: true,
    roles: ["admin", "editor"],
    schema: { title: { required: true, trim: true, min: 3 } },
    cors: true,
  },
  async ({ params, data }) => {
    const updated = await Post.update(params.id, data); // params ya viene resuelto (Next 16 async params)
    if (!updated) throw new HttpError(404, "Publicación no encontrada");
    return { ok: true };
  }
);
```

- Compatible con `useActionState(action, initialState)` (`(prevState, formData)`) y llamadas directas.
- Re-lanza automáticamente errores internos de Next (`redirect()`, `notFound()`, etc.).
- Oculta campos sensibles (`password`, `token`, `secret`) en `values` cuando falla la validación.

---

## ⏰ Cron (tareas programadas)

Scheduler ligero sin dependencias pensado para `src/instrumentation.js` en VPS / PM2 (seguro ante HMR).

```javascript
// src/instrumentation.js
import { Cron } from "@seip/nextjs/cron";

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  Cron.schedule("0 3 * * *", async () => {
    // limpieza diaria a las 03:00 (con protección anti-solapamiento por defecto)
  }, { name: "nightly-cleanup", timezone: "America/Argentina/Buenos_Aires" });
}
```

Soporta sintaxis estándar de 5 campos (`*/15 * * * *`, `0 9 * * 1-5`, `mon-fri`, `jan-dec`) y presets
(`@daily`, `@hourly`, `@weekly`, `@monthly`, `@yearly`). Utilidades: `Cron.validate(expr)`,
`Cron.matches(expr, date)`, `Cron.nextRun(expr)`, `Cron.nextRuns(expr, 5)`, `Cron.list()`, `Cron.stopAll()`.

---

## ✉️ Mailer (SMTP y Resend)

Cliente de correo sin dependencias: SMTP nativo sobre `node:net`/`node:tls` (plain, STARTTLS en 587 o
TLS implícito en 465 con `AUTH PLAIN`/`AUTH LOGIN`), API HTTP de Resend, y modos `memory`/`console`
para desarrollo y tests.

```javascript
import { Mailer } from "@seip/nextjs/mailer";

const mailer = new Mailer(); // usa SMTP_HOST, RESEND_API_KEY o cae a "memory"

await mailer.send({
  to: "cliente@ejemplo.com",
  subject: "Bienvenido a la plataforma",
  text: "Hola, tu cuenta ya está lista.",
  html: "<h1>Hola</h1><p>Tu cuenta ya está lista.</p>",
  attachments: [{ filename: "factura.pdf", content: pdfBuffer, contentType: "application/pdf" }],
});
```

---

## 🗄️ Caché con prefijo, Redis y `use cache`

Evita colisiones entre apps en un mismo servidor o Redis compartido usando un prefijo automático por aplicación.

Orden de resolución de prefijo: `Cache.setPrefix(...)` → `CACHE_PREFIX` → `APP_NAME` → `name` de `package.json` → `"seip"`.

```javascript
import { Cache } from "@seip/nextjs/cache";

// 1. Etiquetas y claves con prefijo (ej: "mi-app:products:1")
Cache.prefix();                 // "mi-app"
Cache.tag("products");          // "mi-app:products"
Cache.key("products", 1);       // "mi-app:products:1"

// 2. Compatible con Next.js "use cache"
export async function getCatalog() {
  "use cache";
  await Cache.applyTags("products");
  return Product.all();
}

// Invalida memoria/Redis + Next.js cacheTag ("revalidateTag" / "updateTag")
await Cache.revalidate([Product, "catalog"]);
await Cache.update("products");

// 3. Caché en memoria LRU (globalThis) o Redis nativo (si defines REDIS_URL)
const stats = await Cache.remember("home:featured", 300, async () => Product.all({ limit: 6 }), {
  tags: ["products"],
});
await Cache.invalidateTag("products");
await Cache.clear(); // En Redis usa SCAN MATCH <prefix>:* (nunca borra otras apps)
```

- `Model.getCacheTag(id?)` y `Model.invalidateCache(id?)` usan `Cache.tag` automáticamente (`"mi-app:model:products"` / `"mi-app:model:products:42"`).
- `safeAction({ revalidateTags: [Product, "dashboard"] })` pasa los tags por `Cache.revalidate()`.
- Si defines `REDIS_URL=redis://...` (o `rediss://...`), `Cache` usa un cliente RESP2 nativo sin dependencias externas.
- En rutas Go (`make:go`), `internal/seip/cache.go` incluye `seip.CachePrefix()`, `seip.CacheTag(...)`, `seip.CacheKey(...)` y `seip.ModelTag(...)` con exactamente la misma convención.

---

## 📋 Logger estructurado y visor en Admin

Registro diario estilo Lila organizado por fecha (`<logDir>/YYYY-MM-DD/<type>.log`) en formato JSONL con redacción automática de secretos (`password`, `token`, `secret`, `authorization`, `otp`, query params `?token=...&code=...`).

```javascript
import { Logger } from "@seip/nextjs/logger";

await Logger.info("Usuario autenticado", { userId: 7, type: "auth" });
await Logger.warn("Uso alto de memoria", { rssMb: 512 });
await Logger.error(err, { route: "/api/orders", url: "/api/orders?token=secret123" });
await Logger.audit("order.approved", { orderId: 104 });
await Logger.request(request, { status: 200, durationMs: 14 });

// Lectura y limpieza programática
const { dates, files, entries } = await Logger.listLogs({ level: "error", limit: 100 });
await Logger.clearLogs({ date: "2026-12-10", type: "error" });
```

- `safeAction` y `apiHandler` registran automáticamente los errores 500 en `logs/YYYY-MM-DD/error.log` (desactívalo por ruta con `logErrors: false`).
- El Panel Admin incluye **`/admin/logs`** (`/api/admin/logs`) para filtrar por fecha, tipo, nivel y búsqueda, inspeccionar stack traces y limpiar logs, además de estadísticas y botón **"Limpiar caché"** en **`/admin`** (`/api/admin/cache`).

---

## 🔐 Auth Templates, `better-auth` y Mailer en desarrollo

Genera todo el flujo de autenticación de usuarios finales con un comando:

```bash
npx seip make:auth
# Opcional con puente better-auth:
npx seip make:auth --better-auth
```

Crea (auto-detectando `src/` o raíz, JS o TypeScript, con diseño Material Bootstrap):
- Modelo `models/user.js` (con campos 2FA TOTP y tokens de recuperación) y tabla `users`.
- `actions/auth.js` (`register`, `login`, `verifyLoginOtp`, `forgotPassword`, `resetPassword`, `updateProfile`, `changePassword`, `beginTwoFactorSetup`, `confirmTwoFactorSetup`, `disableTwoFactor`, `logout`).
- Layouts dedicados con `robots: { index: false, follow: false }` en `/auth/layout.jsx` y `/dashboard/layout.jsx` (AppBar con línea de acento pink `--mdl-accent`).
- `/dashboard` tiene la barra azul siempre visible con un botón "Menú" que abre un drawer lateral (`dashboard/dashboard-shell.jsx`), en todos los tamaños de pantalla. Para agregar links edita el arreglo `DASHBOARD_NAV`: `{ href: "/dashboard/orders", label: "Pedidos", icon: "list" }` (opcional `exact` y `roles`).
- Páginas listas en `/auth/login`, `/auth/register`, `/auth/forgot-password`, `/auth/reset-password`, `/dashboard` y `/dashboard/profile` (incluyendo QR SVG TOTP y códigos de recuperación).
- `proxy.js` (o `proxy.ts` si existe `tsconfig.json`) protegiendo `/dashboard/:path*` y `/admin/:path*` con `Auth.handleProxy`.

**Mailer en desarrollo:** Si no tienes configurado `SMTP_HOST` ni `RESEND_API_KEY` (fuera de `NODE_ENV=test`), `new Mailer()` usa automáticamente el transporte `"console"` e imprime en la terminal el destinatario, asunto y enlace de recuperación / código OTP.

**Puente `better-auth`:** Si tu app usa `better-auth`, conecta su sesión sin perder `Auth.user()`, `safeAction`, `apiHandler` ni `handleProxy()`:

```javascript
import { Auth } from "@seip/nextjs/auth";
import { auth } from "@/lib/auth"; // tu instancia betterAuth(...)

Auth.useAdapter(Auth.fromBetterAuth(auth), { mode: "primary" });
```

---

## 🛡️ Seguridad, headers y CSP

```javascript
import { Security } from "@seip/nextjs/security";

// next.config.mjs
export default {
  async headers() {
    return [{ source: "/(.*)", headers: Security.toNextHeaders({ hsts: true }) }];
  },
};

// En Route Handlers o proxy.js:
const nonce = Security.generateNonce();
const check = Security.verifyOrigin(request); // CSRF protection por Origin/Referer
if (!check.ok) return new Response("Forbidden", { status: 403 });
Security.applyHeaders(response, { nonce });
```

---

## 🔔 Webhooks y API Keys

```javascript
import { Webhooks, ApiKey } from "@seip/nextjs/webhooks";

// Enviar webhook firmado con HMAC-SHA256 (t=<unix>,v1=<hex>) y reintentos exponenciales
await Webhooks.send("https://cliente.com/webhook", { orderId: 99 }, {
  secret: process.env.WEBHOOK_SECRET,
  event: "order.paid",
  retries: 3,
});

// Verificar firma entrante (soporta "t=...,v1=..." y "sha256=..." en tiempo constante)
const result = Webhooks.verify(rawBody, request, process.env.WEBHOOK_SECRET, {
  toleranceSeconds: 300,
});

// API Keys para tus clientes (solo guarda prefix y hash SHA-256)
const created = ApiKey.generate({ prefix: "seip_live" });
const token = ApiKey.extract(request);
const ok = ApiKey.verify(token, stored.hash);
const allowed = ApiKey.hasScope(stored, "orders:write");
```

En Go (`make:go`), `internal/seip/webhooks.go` provee `seip.SignWebhook`, `seip.VerifyWebhookSignature` y `seip.VerifyWebhookRequest` compatibles.

---

## 🗂️ Generador de CRUD (`make:crud`)

```bash
npx seip make:crud Product [--auth] [--route=productos] [--force]
```

Inspecciona el esquema del modelo y genera Server Actions (`safeAction` con `Model.validator` y revalidación de caché), formulario validado (`form.jsx`), tabla responsiva `<DataTable exportable={false} />` (`table.jsx`) y rutas `/products`, `/products/new` y `/products/[id]/edit`.

- La tabla se crea con una migración (`database/migrations/*_create_<tabla>.sql`), así `deploy` también la crea en la VPS.
- `--auth` protege todo el CRUD: las Server Actions usan `auth: true` y cada página (listado, `/new`, `/[id]/edit`) llama a `requireCrudSession()` (`require-session.js`) antes de leer datos, redirigiendo a `/auth/login?from=/products`. No se usa un `layout.jsx` porque Next.js renderiza layout y página en paralelo: un layout no protege los datos de la página.

---

## ⚙️ Cola de trabajos (`Queue`)

```javascript
import { Queue } from "@seip/nextjs/queue";

Queue.define("send-welcome", async (payload) => {
  await Mailer.send({ to: payload.email, subject: "Hola", text: "Bienvenido" });
});

await Queue.enqueue("send-welcome", { email: "ana@ejemplo.com" }, {
  delaySeconds: 10,
  maxAttempts: 5,
});

Queue.start({ intervalMs: 2000, concurrency: 5 });
```

Usa la tabla `_seip_jobs` en SQLite, PostgreSQL o MySQL, soporta backoff exponencial ante errores, inspección con `Queue.stats()` / `Queue.list()` y reintento manual con `Queue.retry(id)`.

---

## 🌐 I18n multilenguaje

```javascript
import { I18n } from "@seip/nextjs/i18n";

I18n.loadDir("locales"); // es.json, en.json...
const locale = I18n.detectLocale(request, ["es", "en"], "es");
I18n.t("cart.items", { count: 3, user: "Ana" }, locale);
```

---

## 📡 SSE en Node.js

```javascript
// src/app/api/events/route.js
import { Sse } from "@seip/nextjs/sse";

export async function GET(request) {
  return Sse.channelResponse("orders", request, {
    heartbeatMs: 15000,
    initialEvent: { event: "connected", data: { ok: true } },
  });
}

// Publica eventos desde cualquier Server Action o webhook:
Sse.publish("orders", "order.created", { id: 101 });
```

---

## 💚 Health Checks

```javascript
// src/app/api/health/route.js
import { Health } from "@seip/nextjs/health";

export const dynamic = "force-dynamic";
export const GET = Health.handler({ includeSystem: true });
```

Verifica conexión a BD, latencia de Caché/Redis y cheques personalizados devolviendo HTTP `200` (`ok`/`degraded`) o `503` (`error`).

---

## 💾 Backups de base de datos

```bash
npx seip db:backup [--keep=10] [--no-gzip] [--list]
npx seip db:restore database/backups/backup-2026-12-10.sqlite.gz
```

En SQLite ejecuta snapshots atómicos con `VACUUM INTO` y compresión gzip (`database/backups/*.sqlite.gz`); en PostgreSQL/MySQL utiliza `pg_dump`/`mysqldump` con rotación automática.

---

## ⚙️ Config y modo desktop

```javascript
import { Config } from "@seip/nextjs/config";

Config.appDir();       // raíz de la app (APP_DIR o cwd)
Config.userDataDir();  // carpeta escribible: cwd en VPS, userData en Electron
Config.isDesktop();    // true en Electron / DESKTOP_MODE=true
Config.isWeb();        // true en entorno web / servidor
Config.target();       // "desktop" | "web"
Config.props();        // { debug, desktop, title, appUrl, port, ... }
```

En desktop, la base SQLite, los uploads y las sesiones revocadas se guardan en `userDataDir`
(nunca dentro del `.asar`, que es de solo lectura). Si la base no existe en el primer arranque,
se copia la plantilla empaquetada.

---

## 💻 CLI

`npx seip <comando>` (también `npx seip-next` o `npx @seip/nextjs`).

```bash
# Inicialización rápida de proyecto Next.js
npx seip init                            # interactivo (pregunta todo)
npx seip init [--auth] [--admin [--user --password]] [--seo] [--desktop] [--agents] [--src | --no-src]
              [--name] [--port] [--no-ui] [--no-install] [--force] [--yes] [--interactive]

# Modelos, CRUD y migraciones
npx seip make:model User [--dir=src/models]
npx seip make:crud Product [--auth] [--route=products] [--force]
npx seip make:migration [nombre] [--yes]
npx seip migrate
npx seip migrate:status
npx seip migrate:rollback

# Seeds y Backups
npx seip make:seed users
npx seip seed [--force]
npx seip db:backup [--list] [--keep=10] [--no-gzip]
npx seip db:restore <archivo>

# Autenticación y Panel Admin
npx seip make:auth [--better-auth] [--no-proxy] [--force]
npx seip admin --user "admin@example.com" --password "password123"
npx seip admin --user "admin@example.com" --reset-2fa

# Diagnóstico y Go Route Handlers (Next.js 16.5+ route.go)
npx seip doctor [--json]
npx seip make:go [init | sse <ruta> | model <Modelo>]

# UI (Bootstrap 5.3 + @seip/bootstrap-material)
npx seip make:ui [componentes...] [--list] [--dir=src/ui] [--force]

# SEO y WebSocket
npx seip make:seo
npx seip ws:start 3001 --auth

# Deploy VPS (empaquetado versionado + SSH/SCP + PM2 + Nginx + Certbot)
npx seip deploy [--version=0.0.1] [--build] [--pack-only] [--upload] [--host=1.2.3.4] [--user=root]
                [--include-env] [--ssl] [--no-migrate] [--no-nginx] [--no-certbot] [--allow-foreign-binaries]
npx seip make:ecosystem [--start]
npx seip nginx:conf midominio.com 3000 /var/www/proyecto
npx seip nginx:conf midominio.com --ssl [--www | --no-www] [--with-ws]

# Desktop (Electron separado con rutas shared/web/desktop y enlaces)
npx seip make:desktop [--force]
npx seip desktop:sync
```

---

## 🚀 Despliegue en VPS (Deploy CLI + SSH/SCP + PM2 + Nginx)

### Despliegue guiado desde Windows / macOS / Linux (`npx seip deploy`)

```bash
npx seip deploy                 # interactivo: empaqueta deploy/<version>/ y sube por SCP/SSH
npx seip deploy --pack-only     # solo genera deploy/<version>/ y .tar.gz en local
```

Qué hace `npx seip deploy`:
1. Crea `deploy/<version>/` (ej. `deploy/0.0.1/`) con el build `standalone` o `standard`, `public/`, `ecosystem.config.cjs`, `nginx.conf` (apuntando a `/var/www/<app>/public`), `deploy-manifest.json` y `deploy/<app>-<version>.tar.gz`.
2. Pregunta usuario SSH, IP, puerto, llave opcional (o contraseña nativa de OpenSSH), carpeta destino (por defecto `/var/www/<app>`), si configurar **Nginx** y si ejecutar **Certbot**.
3. En la VPS preserva `.env`, `database/`, `logs/` y `public/uploads/` al extraer la nueva versión, verifica/instala PM2, ejecuta `npm install --omit=dev` si no es standalone y corre `pm2 startOrReload ecosystem.config.cjs --update-env && pm2 save`.
4. Si `/etc/nginx/sites-available/<domain>` ya existe, ofrece **mantenerlo**, **actualizarlo** (con respaldo `.bak` y rollback automático si `nginx -t` falla) o **editarlo** antes de recargar Nginx.
5. Aplica las migraciones de `database/migrations` en la VPS con el CLI incluido en el paquete (`--no-migrate` para omitirlo). `make:auth` y `admin` generan migraciones `*_create_users.sql` / `*_create_admins.sql`, así la BD de producción se crea con `migrate`; luego crea el admin allí con `node node_modules/@seip/nextjs/bin/cli.js admin --user-only --user <email>`.

Notas para desplegar desde Windows:
- El `.env` local **nunca** se sube salvo `--include-env` (aunque Next.js lo copie dentro de `.next/standalone`).
- Los módulos nativos compilados para Windows/macOS (`sharp`, `better-sqlite3`, `bcrypt`…) se quitan del paquete y se reinstalan para Linux en la VPS.
- El archivo se extrae ignorando dueño/permisos de Windows (`umask 022`, sin archivos 777) y se borran los archivos de la versión anterior que ya no existen.
- Con `--ssl`, el primer deploy usa `nginx.http.conf` hasta que Certbot emite el certificado.
- Los Go Route Handlers (`route.go`) se compilan para el SO del build y Next.js no soporta compilación cruzada: si los usas, haz el build en Linux (el deploy aborta si detecta un binario Go no-Linux). En WSL usa una copia del proyecto en el disco de Linux (`git clone` en `~/app`, `npm ci`, `npx seip deploy --build`): correr `npm install` desde WSL sobre la carpeta de Windows reemplaza los módulos nativos (sharp, `@next/swc`) y rompe el proyecto en Windows.

### Despliegue manual en VPS (PM2 + Nginx)

```bash
# En el servidor (Ubuntu/Debian), con Node 22+ y PM2 instalados
git clone <repo> /var/www/proyecto && cd /var/www/proyecto
npm ci
cp .env.example .env && nano .env           # JWT_SECRET, DATABASE_URL, APP_URL…
npx seip migrate
npm run build

npx seip make:ecosystem --start              # genera ecosystem.config.cjs y arranca con PM2
pm2 save && pm2 startup

npx seip nginx:conf midominio.com 3000 /var/www/proyecto   # config HTTP + pasos de Certbot
sudo certbot --nginx -d midominio.com
npx seip nginx:conf midominio.com --ssl                    # config HTTPS final
```

- `ecosystem.config.cjs` lee `.env` cuando PM2 lo carga (no copia secretos al archivo). Tras editar
  `.env`: `pm2 reload ecosystem.config.cjs --update-env`.
- Next escucha en `127.0.0.1`: solo nginx es público.
- Con `output: "standalone"` se define `APP_DIR` con la raíz del proyecto, así la BD, los uploads y
  las sesiones revocadas no quedan dentro de `.next/standalone` (que se borra en cada build).
  Recuerda [`registerModule`](#output-standalone-con-un-driver-opcional) si usas `pg`/`mysql2`.
- La config de nginx incluye gzip, límite de 100 MB, caché inmutable de `/_next/static`, sirve
  `public/` (uploads incluidos) y opcionalmente `/ws`.

Actualizar: `git pull && npm ci && npx seip migrate && npm run build && pm2 reload all`.

---

## 🖥️ Aplicación de escritorio (Electron escalable con rutas `shared`/`web`/`desktop`)

La app de escritorio vive en `desktop/` como un proyecto Next.js standalone propio que **re-exporta las páginas y servicios compartidos de `src/` sin duplicar código**, separando limpiamente rutas `webOnly` de rutas `desktopOnly`.

1. Genera el scaffold: `npx seip make:desktop`. Crea `desktop/seip.desktop.json`, `next.config.mjs`,
   `instrumentation.js`, `main/` (proceso principal, preload, preferencias), `docs/manual.md`, `docs/about.md`
   y `scripts/`. Si `desktop/` ya existe, no pisa tus archivos (`main/background.js`, `docs/*.md`,
   `next.config.mjs`); `--force` los reemplaza guardando una copia `.bak`. `package.json` se fusiona.
2. Configura la app en `desktop/seip.desktop.json`. Ejemplo de un programa de contabilidad offline que arranca
   en el panel, sin landing, sin login, sin admin y sin pagos:
   ```json
   {
     "productName": "Contabilidad",
     "appDir": "src/app",
     "startRoute": "/dashboard",
     "routes": {
       "include": [],
       "exclude": ["/", "(auth)", "/auth", "/admin", "/api/admin", "/api/pagos*", "/api/webhooks*", "/pago", "/reporte-publico"]
     },
     "autoLogin": { "enabled": true, "email": "usuario@local.desktop", "name": "Usuario", "role": "user" },
     "env": { "include": ["APP_NAME", "CACHE_PREFIX", "NEXT_PUBLIC_*"] },
     "database": { "seed": false, "template": null },
     "menu": { "go": [
       { "label": "Panel", "route": "/dashboard", "accelerator": "CmdOrCtrl+1" },
       { "label": "Asientos", "route": "/asientos", "accelerator": "CmdOrCtrl+2" }
     ] },
     "window": { "width": 1280, "height": 800, "minWidth": 900, "minHeight": 600 },
     "links": {}
   }
   ```
   | Clave | Qué hace |
   | --- | --- |
   | `startRoute` | Ruta con la que abre la app. Si `/` queda excluida, `/` redirige aquí. |
   | `routes.exclude` | Rutas que **no** entran en la app (ni su código en el servidor empaquetado). `"/admin"` excluye todo lo que cuelga de `/admin`; `"/api/webhooks*"` cualquier ruta que empiece así; `"(auth)"` un grupo de rutas; `"/"` solo la home. |
   | `routes.include` | Lista blanca opcional: si tiene algo, solo entran esas rutas (mismos patrones). |
   | `autoLogin` | Sesión local offline: la app abre sin pantalla de login con un usuario local (se crea solo en la base de cada instalación). Cookie y scope por defecto `auth` / `user`, igual que el panel. Si algo manda a `loginRoutes`, la ventana vuelve a `startRoute`. Con auto login el panel oculta "Cerrar sesión". |
   | `env.include` | Variables del `.env` de la web que sí van a la app. Por defecto `APP_NAME`, `CACHE_PREFIX` y `NEXT_PUBLIC_*`. |
   | `database.seed` | Incluye `database/seeds` y los ejecuta en la primera apertura. |
   | `database.template` | Base inicial a copiar en la primera apertura (si no, la app crea la base vacía y corre las migraciones). |
   | `menu.go` | Atajos del menú **Ir**. |

   Las claves antiguas (`webOnly`, `desktopOnly`, `exclude`, `links`) siguen funcionando.

   `desktop/next.config.mjs` hereda del `next.config` de la web las opciones que afectan a las páginas
   compartidas (`cacheComponents`, `partialPrefetching`, `cacheLife`, `reactCompiler`, `images`,
   `experimental`…), así `"use cache"` compila igual en las dos. `env`, redirects y rewrites no se heredan;
   opciones solo para desktop van en `seip.desktop.json` → `"next": { ... }`.
   El build de desktop prerenderiza contra una base temporal vacía y migrada (`desktop/.build-data/`),
   nunca contra tu base de desarrollo: cada instalación revalida lo cacheado con sus propios datos.

   **Secretos: nada del servidor web viaja en el instalador.** Todo lo que va dentro de una app de escritorio
   se puede extraer, así que:
   - Del `.env` solo se copian las claves de `env.include`. `JWT_SECRET` nunca: cada instalación genera el suyo.
   - Lo que la app necesite y no sea secreto va en `desktop/.env.desktop` (hay un `.env.desktop.example`).
   - `prepare-server` falla si encuentra el valor de un secreto del `.env` (`*_SECRET`, `*_TOKEN`,
     `*_KEY`, `PASSWORD`…) dentro del servidor compilado. Si pasa, esa ruta usa el secreto: exclúyela.
   - Pagos (Mercado Pago, PayPal), webhooks y licencias se quedan en la web. Si la app de escritorio
     necesita algo online, llama a una API de tu servidor web, que es quien guarda las claves.
   - No se empaqueta tu base de desarrollo: la app trae las migraciones y crea su base en la carpeta de datos.
3. Sincroniza enlaces cuando agregues rutas nuevas: `npx seip desktop:sync` (respeta cualquier archivo `desktop-only` que escribas manualmente en `desktop/app/`).
4. En `proxy.js` también puedes bloquear rutas por entorno con `desktopOnlyRoutes` / `webOnlyRoutes`:
   ```javascript
   Auth.handleProxy(request, {
     desktopOnlyRoutes: ["/desktop/*"],
     webOnlyRoutes: ["/pricing", "/blog/*"],
     desktopFallback: "/dashboard",
   });
   ```
5. Compila e instala:
   ```bash
   npx seip migrate
   cd desktop
   npm install
   npm run build:next       # sincroniza rutas y compila el standalone separado de desktop
   npm run build:dir        # app sin instalador en dist/win-unpacked (prueba rápida)
   npm run build:win        # Windows Setup (.exe, NSIS)
   npm run build:portable   # Windows Portable (.exe autónomo)
   npm run build:mac        # macOS (.zip)
   npm run build:linux      # Linux (AppImage / tar.gz)
   npm run build:all        # todas las plataformas
   ```

Menús y ventanas que trae la app:
- **Archivo**: Preferencias (`Ctrl+,`), Abrir carpeta de datos, Salir.
- **Editar**: Deshacer, Rehacer, Cortar, Copiar, Pegar, Seleccionar todo. El clic derecho muestra lo mismo.
- **Ver**: Recargar, zoom, pantalla completa (las herramientas de desarrollo solo en dev).
- **Ir**: Atrás, Adelante, Inicio y los atajos de `menu.go`.
- **Ayuda**: Manual (`F1`, renderiza `desktop/docs/manual.md` con índice) y Acerca de (`desktop/docs/about.md` + versiones).
- **Preferencias**: tema (sistema/claro/oscuro), tamaño del texto, abrir maximizada, recordar tamaño y posición.
  Se guardan en `preferences.json` en la carpeta de datos.

`desktop/main/preload.cjs` expone el bridge seguro `window.seipDesktop` (`isDesktop`, `getAppVersion`,
`getAppInfo`, `getUserDataPath`, `openUserDataFolder`, `openExternal`, `selectFile`, `showManual`,
`showAbout`, `showPreferences`, `getPreferences`, `setPreference`, `onPreferencesChanged`) con
`contextIsolation: true` y `sandbox: true` (por eso es CommonJS).

Desarrollo:

```bash
cd desktop && npm run dev    # sincroniza rutas, levanta Next dev de desktop/ (puerto libre desde 3210) y abre Electron
cd desktop && npm start      # prueba el servidor empaquetado sin generar instalador
```

`npm run dev` de desktop no necesita el servidor web: arranca su propio `next dev` con el `.env` de la raíz
filtrado igual que el instalador (más tu `JWT_SECRET` de desarrollo), la misma base de datos de desarrollo
(`database/app.db`) y el mismo auto login. Al cerrar la ventana de Electron se detiene todo.
`desktop/` es un paquete aparte: `npx seip init` instala sus dependencias si eliges Electron e instalar;
si no, corre `npm install` dentro de `desktop/`.

Qué hace el scaffold (y por qué):
- **Electron + electron-builder directamente**, sin Nextron: la interfaz es el servidor standalone,
  no hace falta una carpeta `renderer/`.
- **Electron 45** (Node 22+): necesario para `node:sqlite`. Electron 34 trae Node 20 y la app se
  quedaba sin base de datos.
- El servidor corre en un `utilityProcess`, escucha **solo en `127.0.0.1`** (vía `HOSTNAME`, que
  es lo que lee el `server.js` de Next) en un puerto libre, y la ventana se abre cuando responde.
- Cada instalación genera su propio **`JWT_SECRET`** en userData (no viaja en el instalador).
- Una sola instancia a la vez; los links externos se abren en el navegador del sistema.
- `prepare-server` copia `.next/static` y `public/` al standalone y avisa si encuentra addons
  nativos que no funcionan con el ABI de Electron (`better-sqlite3`). Los defaults
  (`node:sqlite` + `scrypt`) no usan ninguno.

Para firmar los instaladores (recomendado en Windows y obligatorio para distribuir en macOS),
configura `build.win.certificateFile` / `build.mac.identity` en `desktop/package.json` según la
documentación de electron-builder.

---

## 🩺 Next.js 16: compatibilidad y solución de problemas

| Síntoma | Causa | Solución |
| --- | --- | --- |
| `Module not found: Can't resolve 'bcrypt'` (o `pg`, `mysql2`, `multer`) al compilar | 0.0.3 importaba los opcionales de forma estática | Actualiza a 0.0.4. Quita `serverExternalPackages: ["@seip/nextjs"]`. |
| `Classes or null prototypes are not supported` al prerenderizar | Filas de `node:sqlite` con prototipo nulo (0.0.3) | Actualiza a 0.0.4: las filas ya son objetos planos. |
| Login responde 200 pero no llega la cookie | El paquete estaba en `serverExternalPackages`, o se llamó `login()` desde un Server Component | Quita `serverExternalPackages`. Llama a `login()` desde una Server Action o Route Handler. Revisa el `console.warn` y `cookieSet`. |
| Request con `Authorization: Bearer` pasa el proxy pero la ruta da 401 | `Auth.user()` solo leía cookies (0.0.3) | Actualiza a 0.0.4. |
| En standalone: `'pg' package is not installed` | El driver no se copió a `.next/standalone` | Usa `registerModule("pg", pg)`. |
| `ExperimentalWarning: SQLite is an experimental feature` | Aviso de Node sobre `node:sqlite` | Informativo, no afecta. |
| Archivos subidos dan 404 | `next start` no sirve archivos nuevos de `public/` | Usa nginx o la ruta `Upload.serve`. |
| Server Action con archivos falla por tamaño | Límite de 1 MB | `experimental.serverActions.bodySizeLimit`. |
| `[AUTH WARNING] ... cookies() is not available here` durante `next build` con `cacheComponents` | 0.0.4 tomaba el error intencional del prerender (`HANGING_PROMISE_REJECTION`) como falta de contexto | Actualiza a 0.0.5. El aviso era falso: la ruta ya se clasificaba como dinámica. |
| `used Date.now() before accessing uncached data` en una ruta con `Auth.user()` | Prerender con `cacheComponents` | Actualiza a 0.0.5 (llama a `connection()` por ti), o pon `await connection()` antes. |
| `revalidateTag` con un argumento está deprecado | Next 16 pide perfil | Usa `revalidateTag(tag, "max")` en tu código; `Model` ya lo hace. |
| `[AUTH ERROR] JWT_SECRET is not configured` | Falta la variable | Defínela (32+ caracteres en producción). |
| `useConfirm() requires <ConfirmProvider>` | Falta el provider | Envuelve el layout con `<UIProvider>`. |
| Los componentes UI se ven sin estilos | Faltan `bootstrap` / `@seip/bootstrap-material` o `theme.css` | Instala `npm install bootstrap @seip/bootstrap-material` e importa los CSS en `globals.css`. |

Notas para Next 16:
- `proxy.js` reemplaza a `middleware.js` y corre en Node.js: `Auth.handleProxy` y `RateLimit`
  funcionan ahí sin cambios.
- `cookies()`, `headers()` y `searchParams` son asíncronos: usa `await searchParams` antes de
  `TableQuery.parse`.
- `revalidateTag(tag, "max")` se usa internamente (perfil requerido en Next 16).
- Turbopack es el bundler por defecto en `dev` y `build`: el paquete compila sin configuración.

---

## 🆕 Novedades 0.3.0

**Nuevo y mejoras**
- **Bootstrap 5.3 + `@seip/bootstrap-material` por defecto (sin Tailwind)**: todos los componentes en `ui/`, templates (`auth`, `admin`, `crud`), `make:ui` y `doctor` usan Bootstrap Material con tarjetas con footer (`ABRIR`), modales flat (`CANCELAR`/`ACEPTAR`), textfields flotantes (`<Input material />`), línea de acento pink en AppBar (`.seip-appbar-accent`) y tema oscuro `data-bs-theme`.
- **`npx seip init`**: inicialización completa de proyectos Next.js (`.env` con `JWT_SECRET` criptográfico, `next.config.mjs` `standalone`, `globals.css`, carpetas base, UI Kit y scaffolds opcionales).
- **Auth estructurado en `/auth/*` + `/dashboard/*`**: layouts con `robots: noindex`, login/register MDL elevados con acceso directo a Crear cuenta y protección simplificada en `proxy.js`.
- **Admin mejorado**: purga de caché por tag desde la UI y soporte de fuentes custom de solo lectura en `AdminKit.registerModels()`.
- **`npx seip deploy`**: empaquetado versionado `deploy/<version>/` + `.tar.gz` y despliegue interactivo SSH/SCP desde Windows a `/var/www/<app>` con preservación de `.env`/`database/`/`public/uploads/`, PM2, manejo de Nginx existente (`keep`/`update`/`edit`) y Certbot.
- **Desktop Mode escalable**: `Config.isWeb()`, `Config.target()`, guards `desktopOnlyRoutes`/`webOnlyRoutes` en `Auth.handleProxy()`, `desktop/seip.desktop.json` con `links` declarativos, `npx seip desktop:sync` y `desktop/main/preload.js`.

---

## 🆕 Novedades 0.2.0

**Nuevo**
- `@seip/nextjs/cache`: sistema de caché con prefijo por aplicación (`CACHE_PREFIX` / `APP_NAME` / `package.json`), helpers `applyTags` / `revalidate` / `update` para Next.js `"use cache"`, store en memoria LRU, cliente Redis RESP2 nativo sin dependencias (`REDIS_URL` + `SCAN` por prefijo) e integración directa en `Model.getCacheTag(id?)`, `safeAction` y `internal/seip/cache.go`.
- `@seip/nextjs/logger` + Admin Logs/Cache: logger diario por carpetas `<logDir>/YYYY-MM-DD/<type>.log` con redacción automática de secretos y queries sensibles; registro automático de errores 500 en `safeAction`/`apiHandler`; visor `/admin/logs`, endpoints `/api/admin/logs` y `/api/admin/cache`, y control "Limpiar caché" en `/admin`.
- `npx seip make:auth`: scaffold completo de autenticación de usuario (`/login`, `/register`, `/forgot-password`, `/reset-password`, `/dashboard`, `/profile` con activación de 2FA por QR SVG), modelo `User`, `proxy.js`/`proxy.ts`, puente `better-auth` (`Auth.useAdapter` + `Auth.fromBetterAuth`) y fallback automático de `Mailer` a `"console"` en desarrollo.
- Toolkit Web & CLIs: `@seip/nextjs/security`, `@seip/nextjs/webhooks` (`Webhooks` + `ApiKey` + `internal/seip/webhooks.go`), `@seip/nextjs/queue`, `@seip/nextjs/i18n`, `@seip/nextjs/sse`, `@seip/nextjs/health`, `@seip/nextjs/backup`, `npx seip make:crud`, `npx seip db:backup` / `db:restore` y `npx seip doctor`.

---

## 🆕 Novedades 0.1.0

**Correcciones**
- `Auth.handleProxy`: ordenación de `roleRoutes` por especificidad (prefijos más largos tienen prioridad), prevención de bucles de redirección entre `guestOnlyRoutes` y `roleRoutes` (incluido `/admin/login` bajo `/admin`).
- `RateLimit.check()`: ahora devuelve `allowed`, `resetAt` y `retryAfter` en el objeto de retorno (consistente con `index.d.ts`).
- `safeAction` y `apiHandler`: prefijo de rate limit aislado por instancia por defecto y corrección en `buildCorsHeaders` (`Vary: Origin`, coincidencia estricta de array de orígenes y manejo seguro de `credentials: true`).
- `WebSocketManager`: espera la carga inicial de `ws` sin race condition al iniciar el servidor; parser de flags CLI (`--flag value` y `--flag=value`) corregido y `--dir` conectado en `make:model`.

**Nuevo**
- `@seip/nextjs/otp`: 2FA TOTP (RFC 6238) con protección anti-replay, generador de QR SVG y ASCII en terminal sin dependencias, códigos de recuperación y Email OTP vía `Mailer`; más `Auth.createTwoFactorChallenge()` / `Auth.verifyTwoFactorChallenge()`.
- `@seip/nextjs/metrics`: métricas reales de servidor (CPU, RAM, disco, proceso Node y ping BD).
- `@seip/nextjs/admin` + `npx seip admin`: panel de administración completo con modelo `Admin`, auth por roles, 2FA activado por defecto, métricas en vivo y visor de modelos solo lectura con `<DataTable mode="url">`.
- `npx seip make:go`: scaffold opcional para `route.go` en Next.js 16.5+ (`internal/seip` con verificación de tokens compatible, hub SSE, stream de métricas y endpoints JSON read-only desde modelos).

---

## 🆕 Novedades 0.0.6

**Correcciones (auditoría de bugs reales y silenciosos)**
- `Database`: invalidación automática de caché al registrar drivers con `registerModule()`, precedencia de configuración explícita sobre `DATABASE_URL`, `_mysqlExec` devuelve `affectedRows`, errores explícitos en fallos de inicialización y `paginate()` seguro ante comentarios SQL al final de la consulta.
- `Model`: `update()` ya no sobrescribe hashes si llega `""` en campos `hash: true`, filtros de `softDelete` en `update()`/`delete()`/`restore()`/`count()`/`exists()`, soporte real de `limit: 0`, `belongsTo` devuelve `null` en `find()` cuando falta la relación, y `Model.validator()` mapea tipos de esquema (`int`, `float`, `boolean`, `date`, `length`).
- `Auth`: validación estricta de `exp` numérico en `verifyToken()` y longitudes de IV/authTag en `decrypt()`, preservación de query string en `?from=` dentro de `handleProxy()`, y limpieza de cookie con flags completos (`httpOnly`, `secure`, `sameSite`).
- `Validator`: `isNumeric` finito, `isISO8601` con verificación real de calendario (rechaza `2026-02-31` y `"123"`), `alpha`/`alphanumeric` con soporte Unicode (`\p{L}`), booleanos de checkbox (`"on"`/`"off"`), `xss` aplicado después de validar longitudes y protección contra prototype pollution.
- `RateLimit`, `TableQuery`, `IA`, `Upload`, `WebSocketManager` y UI: corrección de cabeceras case-insensitive, cuota diaria de `checkAI`, escape `ESCAPE '!'` portable, modelo Claude por defecto `claude-haiku-4-5`, envío de `temperature`/`max_tokens` a Claude/Gemini, TTL en caché IA, `Upload`/`WS` sin top-level `await`, `WS.close()` sin cerrar el servidor HTTP embebido, y correcciones en `Toast.fromResult`, `DataTable` (inyección CSV y selección multipágina), `Modal`/`Drawer`/`Input` (IDs únicos y bloqueo de scroll con ref-count).

**Nuevo**
- `@seip/nextjs/action`: `safeAction`, `apiHandler` y `HttpError` para Server Actions y Route Handlers.
- `@seip/nextjs/auth`: `Auth.safeRedirect()`, `Auth.hasRole()`, `Auth.can()`, `Auth.requireAuth()`, `Auth.requireRole()`, `AuthError` y `roleRoutes` en `handleProxy()`.
- `@seip/nextjs/model`: Query Builder fluido (`Model.query()`), hidratación tipada opt-in (`static hydrate = true | "dates"`), `createMany()`, `increment()`, `decrement()` y `pluck()`.
- `@seip/nextjs/cron`: scheduler de 5 campos + presets sin dependencias.
- `@seip/nextjs/mailer`: envío SMTP nativo (STARTTLS/TLS), Resend HTTP y modo `memory`/`console`.
- `@seip/nextjs/upload`: `Upload.detectMime()`, `verifyMagicBytes`, `Upload.delete()` y soporte `ETag` (`304`) + `Range` (`206`/`416`) en `Upload.serve()`.
- `make:ui`: nuevos componentes `theme-toggle`, `combobox` y `command` (`CommandPalette` `Ctrl+K`).

---

## 🆕 Novedades 0.0.5

**Correcciones**
- `next build` con `cacheComponents` ya no muestra un `[AUTH WARNING] ... cookies() is not available here`
  falso en rutas que usan `Auth.user()`, `Auth.login()` o `Auth.logout()`. Los errores internos de
  Next (`DYNAMIC_SERVER_USAGE`, `HANGING_PROMISE_REJECTION`, redirect/notFound, postpone) se vuelven a
  lanzar sin tocarlos, para que Next los maneje.
- `Auth.user()` llama a `connection()` antes de verificar el token, así Next no registra el
  `Date.now()` de la verificación durante un prerender. Fuera de Next no hace nada.

**Nuevo**
- `isNextInternalError(err)` en `@seip/nextjs/auth`, para tus propios `try/catch`.

---

## 🆕 Novedades 0.0.4

**Correcciones**
- El build con Turbopack ya no falla si `bcrypt`, `pg`, `mysql2`, `better-sqlite3`, `multer` o `ws`
  no están instalados. `serverExternalPackages` ya no es necesario (y conviene quitarlo).
- `node:sqlite` devuelve objetos planos: se pueden pasar a Client Components.
- `Auth.login`/`Auth.logout` avisan con `console.warn` cuando no pueden escribir la cookie;
  `login()` devuelve `cookieSet`.
- `Auth.user()` acepta `Authorization: Bearer`, igual que `handleProxy`.
- `make:desktop` reescrito: Electron 45 sin Nextron, `utilityProcess`, servidor solo en
  `127.0.0.1`, `JWT_SECRET` por instalación, plantilla de BD y espera real a que el servidor responda.

**Nuevo**
- `registerModule()` para usar drivers opcionales con `output: "standalone"`.
- `TableQuery` (`@seip/nextjs/table`): búsqueda, filtros, orden y paginación seguros desde la URL.
- `npx seip make:ui`: componentes con Tailwind v4 (DataTable, Toast, Snackbar, Modal, Confirm,
  Drawer, Tabs, Dropdown, Pagination, Carousel, FileUpload, Input, Select, Checkbox, Switch, Card,
  StatCard, Badge, Alert, Tooltip, Accordion, Skeleton, Spinner, EmptyState).
- `DataTable`: `rowActions` (ver / editar / eliminar como links o botones, con confirmación,
  toast del resultado y refresco automático).

---

## 📄 Licencia

MIT © Seip25
