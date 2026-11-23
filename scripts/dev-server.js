import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { Auth, Validator, TableQuery, Cron, safeAction, apiHandler, Mailer } from "../index.js";
import { UI_COMPONENTS } from "../core/cli/ui.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));

const MODULES = [
  { name: "Database", subpath: "@seip/nextjs/database", desc: "SQLite / PostgreSQL / MySQL driver unificado + transacciones" },
  { name: "Model", subpath: "@seip/nextjs/model", desc: "ORM, Query Builder fluido, hydrate opt-in, softDelete y relaciones" },
  { name: "Auth", subpath: "@seip/nextjs/auth", desc: "JWT AES-256-GCM, RBAC, safeRedirect y handleProxy para Next 16" },
  { name: "Action", subpath: "@seip/nextjs/action", desc: "safeAction (Server Actions) + apiHandler (Route Handlers) + HttpError" },
  { name: "Validator", subpath: "@seip/nextjs/validate", desc: "Validación ES/EN, trim, coerce, XSS, Unicode y FormData/Request" },
  { name: "TableQuery", subpath: "@seip/nextjs/table", desc: "Búsqueda segura, orden, filtros por columna y paginación SQL" },
  { name: "RateLimit", subpath: "@seip/nextjs/ratelimit", desc: "Rate limiting por IP detrás de nginx + cuotas AI por minuto/día" },
  { name: "Upload", subpath: "@seip/nextjs/upload", desc: "Subida segura, magic bytes, delete, ETag 304 y Range 206" },
  { name: "Cron", subpath: "@seip/nextjs/cron", desc: "Scheduler 5 campos + presets sin dependencias y seguro ante HMR" },
  { name: "Mailer", subpath: "@seip/nextjs/mailer", desc: "SMTP nativo (STARTTLS/TLS), Resend HTTP y modo memory/console" },
  { name: "IA", subpath: "@seip/nextjs/ia", desc: "Multi-proveedor (DeepSeek, OpenAI, Claude, Gemini) + cache TTL" },
  { name: "WebSocketManager", subpath: "@seip/nextjs/ws", desc: "Salas, heartbeat y servidor WS standalone o embebido" },
  { name: "Hash", subpath: "@seip/nextjs/hash", desc: "scrypt nativo (zero-dep) o bcrypt opcional con needsRehash" },
  { name: "SEO", subpath: "@seip/nextjs/seo", desc: "Metadata, OpenGraph, robots, sitemap y JSON-LD para Next.js" },
];

const FAVICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="8" fill="#4f46e5"/><path d="M9 11.5L16 8l7 3.5v9L16 24l-7-3.5v-9z" fill="none" stroke="#fff" stroke-width="2.2" stroke-linejoin="round"/><path d="M16 14.5V24M9 11.5l7 3 7-3" fill="none" stroke="#c7d2fe" stroke-width="1.8" stroke-linecap="round"/></svg>`;

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error("Payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(new Error("Invalid JSON body"));
      }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, data) {
  const payload = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

function runNodeTests() {
  return new Promise((resolve) => {
    const started = Date.now();
    const child = spawn(process.execPath, ["--test", "--test-reporter=spec"], {
      cwd: ROOT,
      env: { ...process.env, NODE_NO_WARNINGS: "1", NO_COLOR: "1" },
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, 25000);

    child.stdout.on("data", (d) => {
      stdout += d.toString("utf8");
    });
    child.stderr.on("data", (d) => {
      stderr += d.toString("utf8");
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const raw = `${stdout}${stderr ? `\n${stderr}` : ""}`.trim();
      const combined = raw.replace(/\x1b\[[0-9;]*m/g, "");
      const passMatch = combined.match(/(?:ℹ|#)\s+pass\s+(\d+)/);
      const failMatch = combined.match(/(?:ℹ|#)\s+fail\s+(\d+)/);
      const testsMatch = combined.match(/(?:ℹ|#)\s+tests\s+(\d+)/);
      resolve({
        ok: code === 0,
        exitCode: code ?? 1,
        total: testsMatch ? Number(testsMatch[1]) : 0,
        passed: passMatch ? Number(passMatch[1]) : 0,
        failed: failMatch ? Number(failMatch[1]) : 0,
        durationMs: Date.now() - started,
        output: combined,
      });
    });
  });
}

function renderDashboardHtml() {
  const uiList = Object.entries(UI_COMPONENTS)
    .filter(([k]) => k !== "utils")
    .map(([name, info]) => ({
      name,
      file: info.file,
      client: Boolean(info.client),
      deps: info.deps,
      description: info.description,
    }));

  const initialData = JSON.stringify({
    name: pkg.name,
    version: pkg.version,
    node: process.version,
    modules: MODULES,
    uiComponents: uiList,
    zeroDeps: Object.keys(pkg.dependencies || {}).length === 0,
    exportsCount: Object.keys(pkg.exports || {}).length,
  }).replace(/</g, "\\u003c");

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>@seip/nextjs v${pkg.version} — Toolkit Playground & Diagnóstico</title>
  <link rel="icon" href="/favicon.ico" type="image/svg+xml" />
  <style>
    :root {
      --bg: #f8fafc;
      --surface: #ffffff;
      --surface-2: #f1f5f9;
      --border: #e2e8f0;
      --text: #0f172a;
      --muted: #475569;
      --primary: #4f46e5;
      --primary-hover: #4338ca;
      --primary-soft: #eef2ff;
      --ok: #059669;
      --ok-soft: #ecfdf5;
      --danger: #dc2626;
      --danger-soft: #fef2f2;
      --warn: #d97706;
      --warn-soft: #fffbeb;
      --code-bg: #0f172a;
      --code-fg: #e2e8f0;
      --radius: 10px;
      --shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
    }
    html.dark {
      --bg: #090d16;
      --surface: #111827;
      --surface-2: #1e293b;
      --border: #263248;
      --text: #f1f5f9;
      --muted: #94a3b8;
      --primary: #818cf8;
      --primary-hover: #6366f1;
      --primary-soft: rgba(99, 102, 241, 0.16);
      --ok: #34d399;
      --ok-soft: rgba(16, 185, 129, 0.14);
      --danger: #f87171;
      --danger-soft: rgba(239, 68, 68, 0.14);
      --warn: #fbbf24;
      --warn-soft: rgba(245, 158, 11, 0.14);
      --code-bg: #020617;
      --code-fg: #cbd5e1;
      --shadow: 0 1px 3px rgba(0, 0, 0, 0.35);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      -webkit-font-smoothing: antialiased;
    }
    code, pre, .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    }
    .topbar {
      position: sticky;
      top: 0;
      z-index: 20;
      background: var(--surface);
      border-bottom: 1px solid var(--border);
    }
    .topbar-inner {
      max-width: 1200px;
      margin: 0 auto;
      padding: 14px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
    }
    .brand {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .brand-mark {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      background: var(--primary);
      color: #fff;
      display: grid;
      place-items: center;
      font-weight: 700;
      font-size: 14px;
      letter-spacing: -0.02em;
    }
    .brand h1 {
      margin: 0;
      font-size: 16px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }
    .brand p {
      margin: 0;
      font-size: 12px;
      color: var(--muted);
    }
    .topbar-actions {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .version-tag {
      font-size: 12px;
      font-weight: 600;
      padding: 4px 10px;
      border-radius: 6px;
      background: var(--primary-soft);
      color: var(--primary);
      border: 1px solid transparent;
    }
    .btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      font-size: 13px;
      font-weight: 600;
      padding: 8px 14px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      color: var(--text);
      cursor: pointer;
      transition: background 120ms ease, border-color 120ms ease, opacity 120ms ease;
    }
    .btn:hover { background: var(--surface-2); }
    .btn:disabled { opacity: 0.6; cursor: not-allowed; }
    .btn-primary {
      background: var(--primary);
      border-color: var(--primary);
      color: #ffffff;
    }
    .btn-primary:hover { background: var(--primary-hover); border-color: var(--primary-hover); }
    .btn-sm { padding: 5px 10px; font-size: 12px; }
    .container {
      max-width: 1200px;
      margin: 0 auto;
      padding: 24px;
    }
    .stats-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 14px;
      margin-bottom: 22px;
    }
    .stat-card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 16px 18px;
      box-shadow: var(--shadow);
    }
    .stat-label {
      font-size: 12px;
      color: var(--muted);
      font-weight: 500;
    }
    .stat-value {
      margin-top: 4px;
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .stat-sub {
      margin-top: 2px;
      font-size: 12px;
      color: var(--muted);
    }
    .tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      border-bottom: 1px solid var(--border);
      margin-bottom: 22px;
      padding-bottom: 10px;
    }
    .tab {
      padding: 8px 14px;
      font-size: 13px;
      font-weight: 600;
      color: var(--muted);
      background: transparent;
      border: 1px solid transparent;
      border-radius: 8px;
      cursor: pointer;
    }
    .tab:hover { color: var(--text); background: var(--surface-2); }
    .tab[aria-selected="true"] {
      color: var(--primary);
      background: var(--primary-soft);
      border-color: transparent;
    }
    .panel { display: none; }
    .panel.active { display: block; }
    .grid-2 {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 18px;
      align-items: start;
    }
    .card {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px;
      box-shadow: var(--shadow);
    }
    .card-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 14px;
    }
    .card h2 {
      margin: 0;
      font-size: 15px;
      font-weight: 700;
    }
    .card-desc {
      margin: 2px 0 0;
      font-size: 13px;
      color: var(--muted);
    }
    .field { margin-bottom: 12px; }
    .field label {
      display: block;
      font-size: 12px;
      font-weight: 600;
      color: var(--muted);
      margin-bottom: 5px;
    }
    .input, .select {
      width: 100%;
      padding: 8px 11px;
      font-size: 13px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg);
      color: var(--text);
    }
    .input:focus, .select:focus {
      outline: 2px solid var(--primary);
      outline-offset: 1px;
      border-color: var(--primary);
    }
    .row-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }
    .presets {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin: 8px 0 12px;
    }
    .preset-btn {
      font-size: 12px;
      padding: 4px 9px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--text);
      cursor: pointer;
    }
    .preset-btn:hover { border-color: var(--primary); color: var(--primary); }
    pre.output {
      margin: 0;
      padding: 14px;
      border-radius: 8px;
      background: var(--code-bg);
      color: var(--code-fg);
      font-size: 12px;
      line-height: 1.55;
      overflow-x: auto;
      max-height: 400px;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .status-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      padding: 10px 14px;
      border-radius: 8px;
      font-size: 13px;
      font-weight: 600;
      margin-bottom: 12px;
    }
    .status-ok { background: var(--ok-soft); color: var(--ok); }
    .status-err { background: var(--danger-soft); color: var(--danger); }
    .status-idle { background: var(--surface-2); color: var(--muted); }
    .mod-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }
    .mod-item {
      padding: 12px 14px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg);
    }
    .mod-head {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
    }
    .mod-name { font-weight: 700; font-size: 13px; }
    .mod-path { font-size: 11px; color: var(--primary); }
    .mod-desc { font-size: 12px; color: var(--muted); margin-top: 4px; }
    .ui-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 13px;
    }
    .ui-table th, .ui-table td {
      text-align: left;
      padding: 10px 12px;
      border-bottom: 1px solid var(--border);
    }
    .ui-table th {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      background: var(--surface-2);
    }
    .tag {
      display: inline-block;
      font-size: 11px;
      font-weight: 600;
      padding: 2px 7px;
      border-radius: 5px;
    }
    .tag-client { background: var(--warn-soft); color: var(--warn); }
    .tag-server { background: var(--ok-soft); color: var(--ok); }
    @media (max-width: 900px) {
      .stats-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .grid-2, .mod-grid { grid-template-columns: 1fr; }
    }
    @media (max-width: 560px) {
      .topbar-inner { padding: 12px 16px; }
      .container { padding: 16px; }
      .stats-grid { grid-template-columns: 1fr; }
      .row-2 { grid-template-columns: 1fr; }
    }
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand">
        <div class="brand-mark" aria-hidden="true">SN</div>
        <div>
          <h1>@seip/nextjs — Toolkit Playground</h1>
          <p>Banco de pruebas interactivo y diagnóstico en tiempo real</p>
        </div>
      </div>
      <div class="topbar-actions">
        <span class="version-tag mono">v${pkg.version}</span>
        <button id="themeToggleBtn" class="btn btn-sm" type="button" aria-label="Cambiar tema">Tema oscuro</button>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="stats-grid" aria-label="Resumen del paquete">
      <div class="stat-card">
        <div class="stat-label">Módulos Core</div>
        <div class="stat-value" id="statModules">${MODULES.length}</div>
        <div class="stat-sub">Subpath exports ESM + .d.ts</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Componentes UI</div>
        <div class="stat-value" id="statUi">${uiList.length}</div>
        <div class="stat-sub">Tailwind v4 copiables vía CLI</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Dependencias obligatorias</div>
        <div class="stat-value">0</div>
        <div class="stat-sub">Node.js ${process.version} nativo</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Suite de Tests</div>
        <div class="stat-value" id="statTests">Listo</div>
        <div class="stat-sub" id="statTestsSub">Ejecuta node --test abajo</div>
      </div>
    </section>

    <nav class="tabs" role="tablist" aria-label="Secciones del playground">
      <button class="tab" role="tab" aria-selected="true" data-tab="diagnostico" type="button">Diagnóstico y Tests</button>
      <button class="tab" role="tab" aria-selected="false" data-tab="auth" type="button">Auth y safeRedirect</button>
      <button class="tab" role="tab" aria-selected="false" data-tab="validator" type="button">Validator</button>
      <button class="tab" role="tab" aria-selected="false" data-tab="cron" type="button">Cron</button>
      <button class="tab" role="tab" aria-selected="false" data-tab="table" type="button">TableQuery SQL</button>
      <button class="tab" role="tab" aria-selected="false" data-tab="ui" type="button">Catálogo UI (make:ui)</button>
    </nav>

    <!-- TAB 1: DIAGNÓSTICO -->
    <section id="panel-diagnostico" class="panel active" role="tabpanel">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Ejecutar Suite de Tests</h2>
              <p class="card-desc">Corre <code class="mono">node --test</code> contra todos los módulos reales.</p>
            </div>
            <button id="runTestsBtn" class="btn btn-primary" type="button">Ejecutar Suite de Tests</button>
          </div>
          <div id="testStatusBanner" class="status-banner status-idle">
            <span>Sin ejecutar aún en esta sesión</span>
            <span class="mono" id="testDuration"></span>
          </div>
          <pre id="testOutput" class="output">Haz clic en "Ejecutar Suite de Tests" para verificar bugfixes, RBAC, Model Query Builder, Action, Cron, Mailer y Upload.</pre>
        </div>

        <div class="card">
          <div class="card-header">
            <div>
              <h2>Módulos Exportados</h2>
              <p class="card-desc">Arquitectura modular con dependencias opcionales lazy.</p>
            </div>
          </div>
          <div class="mod-grid" id="modulesList"></div>
        </div>
      </div>
    </section>

    <!-- TAB 2: AUTH & SAFEREDIRECT -->
    <section id="panel-auth" class="panel" role="tabpanel">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Probar Auth.safeRedirect, JWT y RBAC</h2>
              <p class="card-desc">Valida protección contra Open Redirect, cifrado AES-256-GCM y permisos.</p>
            </div>
          </div>
          <div class="field">
            <label for="authRedirectInput">URL de redirección (?from=...)</label>
            <input id="authRedirectInput" class="input mono" value="//evil.com/phish" />
          </div>
          <div class="presets">
            <button class="preset-btn mono" data-auth-url="//evil.com/phish" type="button">//evil.com/phish</button>
            <button class="preset-btn mono" data-auth-url="/\\evil.com" type="button">/\\evil.com</button>
            <button class="preset-btn mono" data-auth-url="javascript:alert(1)" type="button">javascript:alert(1)</button>
            <button class="preset-btn mono" data-auth-url="/dashboard?tab=billing&page=2" type="button">/dashboard?tab=billing</button>
          </div>
          <div class="row-2">
            <div class="field">
              <label for="authRoleSelect">Rol del usuario</label>
              <select id="authRoleSelect" class="select">
                <option value="admin">admin</option>
                <option value="editor" selected>editor</option>
                <option value="user">user</option>
              </select>
            </div>
            <div class="field">
              <label for="authPermInput">Permiso a evaluar (Auth.can)</label>
              <input id="authPermInput" class="input mono" value="posts:publish" />
            </div>
          </div>
          <button id="runAuthBtn" class="btn btn-primary" type="button">Evaluar Auth</button>
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Resultado en vivo</h2>
              <p class="card-desc">Salida real de <code class="mono">Auth.safeRedirect</code>, <code class="mono">generateToken/verifyToken</code> y <code class="mono">can()</code>.</p>
            </div>
          </div>
          <pre id="authOutput" class="output">Pulsa "Evaluar Auth" para ejecutar la prueba.</pre>
        </div>
      </div>
    </section>

    <!-- TAB 3: VALIDATOR -->
    <section id="panel-validator" class="panel" role="tabpanel">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Probar Validator (trim, coerce, XSS, ISO8601, Unicode)</h2>
              <p class="card-desc">Verifica fechas reales de calendario, acentos Unicode y saneamiento post-validación.</p>
            </div>
          </div>
          <div class="row-2">
            <div class="field">
              <label for="valName">Nombre (alpha + trim)</label>
              <input id="valName" class="input" value="  José  " />
            </div>
            <div class="field">
              <label for="valEmail">Email</label>
              <input id="valEmail" class="input" value="jose@seip.dev" />
            </div>
          </div>
          <div class="row-2">
            <div class="field">
              <label for="valAge">Edad (number + coerce)</label>
              <input id="valAge" class="input" value="28" />
            </div>
            <div class="field">
              <label for="valDate">Fecha ISO8601</label>
              <input id="valDate" class="input mono" value="2026-02-28" />
            </div>
          </div>
          <div class="row-2">
            <div class="field">
              <label for="valBio">Bio (max 25 + xss)</label>
              <input id="valBio" class="input" value="<b>Hola</b> & mundo" />
            </div>
            <div class="field">
              <label for="valActive">Activo (checkbox boolean)</label>
              <select id="valActive" class="select">
                <option value="on" selected>"on" (checkbox)</option>
                <option value="true">"true"</option>
                <option value="off">"off"</option>
                <option value="invalid">"invalid" (error)</option>
              </select>
            </div>
          </div>
          <div class="presets">
            <button id="valBadDatePreset" class="preset-btn" type="button">Probar fecha inválida (2026-02-31)</button>
            <button id="valGoodPreset" class="preset-btn" type="button">Restaurar datos válidos</button>
          </div>
          <button id="runValidateBtn" class="btn btn-primary" type="button">Validar datos</button>
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Salida de Validator</h2>
              <p class="card-desc">Resultado exacto de <code class="mono">validator.validate()</code>.</p>
            </div>
          </div>
          <pre id="validateOutput" class="output">Pulsa "Validar datos" para ejecutar la prueba.</pre>
        </div>
      </div>
    </section>

    <!-- TAB 4: CRON -->
    <section id="panel-cron" class="panel" role="tabpanel">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Probar Cron Scheduler</h2>
              <p class="card-desc">Parser zero-dep de 5 campos, presets y cálculo de próximas ejecuciones.</p>
            </div>
          </div>
          <div class="field">
            <label for="cronExprInput">Expresión Cron</label>
            <input id="cronExprInput" class="input mono" value="0 9 * * 1-5" />
          </div>
          <div class="presets">
            <button class="preset-btn mono" data-cron="*/15 * * * *" type="button">*/15 * * * *</button>
            <button class="preset-btn mono" data-cron="0 9 * * 1-5" type="button">0 9 * * 1-5</button>
            <button class="preset-btn mono" data-cron="@daily" type="button">@daily</button>
            <button class="preset-btn mono" data-cron="@hourly" type="button">@hourly</button>
            <button class="preset-btn mono" data-cron="invalid expr" type="button">invalid expr</button>
          </div>
          <button id="runCronBtn" class="btn btn-primary" type="button">Calcular próximas 5 ejecuciones</button>
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Próximas ejecuciones</h2>
              <p class="card-desc">Salida real de <code class="mono">Cron.validate()</code> y <code class="mono">Cron.nextRuns()</code>.</p>
            </div>
          </div>
          <pre id="cronOutput" class="output">Pulsa "Calcular próximas 5 ejecuciones".</pre>
        </div>
      </div>
    </section>

    <!-- TAB 5: TABLEQUERY -->
    <section id="panel-table" class="panel" role="tabpanel">
      <div class="grid-2">
        <div class="card">
          <div class="card-header">
            <div>
              <h2>Generador SQL de TableQuery</h2>
              <p class="card-desc">Inspecciona el SQL parametrizado y escape portable <code class="mono">ESCAPE '!'</code> por dialecto.</p>
            </div>
          </div>
          <div class="row-2">
            <div class="field">
              <label for="tqDialect">Dialecto</label>
              <select id="tqDialect" class="select">
                <option value="sqlite" selected>sqlite (?)</option>
                <option value="postgres">postgres ($1, $2...)</option>
                <option value="mysql">mysql (?)</option>
              </select>
            </div>
            <div class="field">
              <label for="tqSearch">Búsqueda (q)</label>
              <input id="tqSearch" class="input" value="100%_real" />
            </div>
          </div>
          <div class="row-2">
            <div class="field">
              <label for="tqSort">Orden (sort)</label>
              <select id="tqSort" class="select">
                <option value="created_at" selected>created_at</option>
                <option value="name">name</option>
                <option value="DROP TABLE users">DROP TABLE users (inválido)</option>
              </select>
            </div>
            <div class="field">
              <label for="tqDir">Dirección (dir)</label>
              <select id="tqDir" class="select">
                <option value="desc" selected>desc</option>
                <option value="asc">asc</option>
              </select>
            </div>
          </div>
          <div class="row-2">
            <div class="field">
              <label for="tqRole">Filtro f_role</label>
              <select id="tqRole" class="select">
                <option value="">(todos)</option>
                <option value="admin" selected>admin</option>
                <option value="editor">editor</option>
              </select>
            </div>
            <div class="field">
              <label for="tqActive">Filtro f_active</label>
              <select id="tqActive" class="select">
                <option value="">(todos)</option>
                <option value="true" selected>true</option>
                <option value="false">false</option>
              </select>
            </div>
          </div>
          <button id="runTableBtn" class="btn btn-primary" type="button">Generar SQL</button>
        </div>
        <div class="card">
          <div class="card-header">
            <div>
              <h2>SQL y Parámetros Generados</h2>
              <p class="card-desc">Salida real de <code class="mono">TableQuery.build()</code>.</p>
            </div>
          </div>
          <pre id="tableOutput" class="output">Pulsa "Generar SQL" para inspeccionar la consulta.</pre>
        </div>
      </div>
    </section>

    <!-- TAB 6: CATÁLOGO UI -->
    <section id="panel-ui" class="panel" role="tabpanel">
      <div class="card">
        <div class="card-header">
          <div>
            <h2>Catálogo de Componentes UI (<code class="mono">npx seip make:ui</code>)</h2>
            <p class="card-desc">Incluye los nuevos <strong>theme-toggle</strong>, <strong>combobox</strong> y <strong>command</strong> (Ctrl+K).</p>
          </div>
          <input id="uiFilterInput" class="input" style="max-width: 260px;" placeholder="Filtrar componente..." aria-label="Filtrar componente UI" />
        </div>
        <div style="overflow-x: auto;">
          <table class="ui-table">
            <thead>
              <tr>
                <th>Componente</th>
                <th>Entorno</th>
                <th>Descripción</th>
                <th>Comando CLI</th>
              </tr>
            </thead>
            <tbody id="uiCatalogBody"></tbody>
          </table>
        </div>
      </div>
    </section>
  </main>

  <script>
    const BOOT = ${initialData};

    // Theme handling
    const rootEl = document.documentElement;
    const themeBtn = document.getElementById("themeToggleBtn");
    function applyTheme(mode) {
      const dark = mode === "dark";
      rootEl.classList.toggle("dark", dark);
      themeBtn.textContent = dark ? "Tema claro" : "Tema oscuro";
      try { localStorage.setItem("seip-playground-theme", mode); } catch {}
    }
    const savedTheme = (() => { try { return localStorage.getItem("seip-playground-theme"); } catch { return null; } })();
    applyTheme(savedTheme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
    themeBtn.addEventListener("click", () => {
      applyTheme(rootEl.classList.contains("dark") ? "light" : "dark");
    });

    // Render modules
    const modulesList = document.getElementById("modulesList");
    modulesList.innerHTML = BOOT.modules.map((m) => \`
      <div class="mod-item">
        <div class="mod-head">
          <span class="mod-name">\${m.name}</span>
          <span class="mod-path mono">\${m.subpath}</span>
        </div>
        <div class="mod-desc">\${m.desc}</div>
      </div>
    \`).join("");

    // Render UI catalog
    const uiBody = document.getElementById("uiCatalogBody");
    const uiFilter = document.getElementById("uiFilterInput");
    function renderUiRows(filter = "") {
      const q = filter.trim().toLowerCase();
      const rows = BOOT.uiComponents.filter((c) => !q || c.name.includes(q) || c.description.toLowerCase().includes(q));
      uiBody.innerHTML = rows.map((c) => \`
        <tr>
          <td class="mono"><strong>\${c.name}</strong></td>
          <td><span class="tag \${c.client ? "tag-client" : "tag-server"}">\${c.client ? "client" : "server"}</span></td>
          <td>\${c.description}</td>
          <td class="mono">npx seip make:ui \${c.name}</td>
        </tr>
      \`).join("");
    }
    renderUiRows();
    uiFilter.addEventListener("input", () => renderUiRows(uiFilter.value));

    // Tabs
    const tabs = [...document.querySelectorAll(".tab")];
    const panels = [...document.querySelectorAll(".panel")];
    tabs.forEach((btn) => {
      btn.addEventListener("click", () => {
        const target = btn.dataset.tab;
        tabs.forEach((t) => t.setAttribute("aria-selected", String(t === btn)));
        panels.forEach((p) => p.classList.toggle("active", p.id === "panel-" + target));
      });
    });

    async function postJson(url, body) {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
      });
      return res.json();
    }

    // 1. Run tests
    const runTestsBtn = document.getElementById("runTestsBtn");
    const testOutput = document.getElementById("testOutput");
    const testStatusBanner = document.getElementById("testStatusBanner");
    const testDuration = document.getElementById("testDuration");
    const statTests = document.getElementById("statTests");
    const statTestsSub = document.getElementById("statTestsSub");

    runTestsBtn.addEventListener("click", async () => {
      runTestsBtn.disabled = true;
      runTestsBtn.textContent = "Ejecutando...";
      testStatusBanner.className = "status-banner status-idle";
      testStatusBanner.firstElementChild.textContent = "Ejecutando node --test...";
      testDuration.textContent = "";
      try {
        const data = await postJson("/api/run-tests");
        testStatusBanner.className = "status-banner " + (data.ok ? "status-ok" : "status-err");
        testStatusBanner.firstElementChild.textContent = data.ok
          ? \`OK — \${data.passed} tests pasaron, \${data.failed} fallaron\`
          : \`FALLÓ — \${data.passed} pasaron, \${data.failed} fallaron\`;
        testDuration.textContent = \`\${data.durationMs} ms\`;
        statTests.textContent = data.ok ? \`\${data.passed}/\${data.total || data.passed}\` : "Error";
        statTestsSub.textContent = data.ok ? "Todos los tests en verde" : \`\${data.failed} fallo(s)\`;
        testOutput.textContent = data.output || "(sin salida)";
      } catch (err) {
        testStatusBanner.className = "status-banner status-err";
        testStatusBanner.firstElementChild.textContent = "Error ejecutando tests";
        testOutput.textContent = String(err);
      } finally {
        runTestsBtn.disabled = false;
        runTestsBtn.textContent = "Ejecutar Suite de Tests";
      }
    });

    // 2. Auth playground
    const authRedirectInput = document.getElementById("authRedirectInput");
    const authRoleSelect = document.getElementById("authRoleSelect");
    const authPermInput = document.getElementById("authPermInput");
    const authOutput = document.getElementById("authOutput");
    document.querySelectorAll("[data-auth-url]").forEach((btn) => {
      btn.addEventListener("click", () => {
        authRedirectInput.value = btn.dataset.authUrl;
        runAuth();
      });
    });
    async function runAuth() {
      const data = await postJson("/api/playground/auth", {
        url: authRedirectInput.value,
        role: authRoleSelect.value,
        permission: authPermInput.value,
      });
      authOutput.textContent = JSON.stringify(data, null, 2);
    }
    document.getElementById("runAuthBtn").addEventListener("click", runAuth);

    // 3. Validator playground
    const valOutput = document.getElementById("validateOutput");
    document.getElementById("valBadDatePreset").addEventListener("click", () => {
      document.getElementById("valDate").value = "2026-02-31";
      runValidate();
    });
    document.getElementById("valGoodPreset").addEventListener("click", () => {
      document.getElementById("valName").value = "  José  ";
      document.getElementById("valEmail").value = "jose@seip.dev";
      document.getElementById("valAge").value = "28";
      document.getElementById("valDate").value = "2026-02-28";
      document.getElementById("valBio").value = "<b>Hola</b> & mundo";
      document.getElementById("valActive").value = "on";
      runValidate();
    });
    async function runValidate() {
      const data = await postJson("/api/playground/validate", {
        name: document.getElementById("valName").value,
        email: document.getElementById("valEmail").value,
        age: document.getElementById("valAge").value,
        date: document.getElementById("valDate").value,
        bio: document.getElementById("valBio").value,
        active: document.getElementById("valActive").value,
      });
      valOutput.textContent = JSON.stringify(data, null, 2);
    }
    document.getElementById("runValidateBtn").addEventListener("click", runValidate);

    // 4. Cron playground
    const cronInput = document.getElementById("cronExprInput");
    const cronOutput = document.getElementById("cronOutput");
    document.querySelectorAll("[data-cron]").forEach((btn) => {
      btn.addEventListener("click", () => {
        cronInput.value = btn.dataset.cron;
        runCron();
      });
    });
    async function runCron() {
      const data = await postJson("/api/playground/cron", { expression: cronInput.value, count: 5 });
      cronOutput.textContent = JSON.stringify(data, null, 2);
    }
    document.getElementById("runCronBtn").addEventListener("click", runCron);

    // 5. TableQuery playground
    const tableOutput = document.getElementById("tableOutput");
    async function runTable() {
      const data = await postJson("/api/playground/table", {
        dialect: document.getElementById("tqDialect").value,
        q: document.getElementById("tqSearch").value,
        sort: document.getElementById("tqSort").value,
        dir: document.getElementById("tqDir").value,
        role: document.getElementById("tqRole").value,
        active: document.getElementById("tqActive").value,
      });
      tableOutput.textContent = JSON.stringify(data, null, 2);
    }
    document.getElementById("runTableBtn").addEventListener("click", runTable);
  </script>
</body>
</html>`;
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", `http://localhost:${PORT}`);
    const { pathname } = url;

    if (req.method === "GET" && pathname === "/") {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return res.end(renderDashboardHtml());
    }

    if (req.method === "GET" && pathname === "/favicon.ico") {
      res.writeHead(200, { "Content-Type": "image/svg+xml", "Cache-Control": "public, max-age=3600" });
      return res.end(FAVICON_SVG);
    }

    if (req.method === "GET" && pathname === "/api/health") {
      return sendJson(res, 200, {
        ok: true,
        name: pkg.name,
        version: pkg.version,
        node: process.version,
        modules: MODULES.length,
        uiComponents: Object.keys(UI_COMPONENTS).length - 1,
        exportsReady: Boolean(Auth && Validator && TableQuery && Cron && safeAction && apiHandler && Mailer),
      });
    }

    if (req.method === "GET" && pathname === "/api/catalog") {
      return sendJson(res, 200, {
        name: pkg.name,
        version: pkg.version,
        modules: MODULES,
        uiComponents: UI_COMPONENTS,
      });
    }

    if (req.method === "POST" && pathname === "/api/run-tests") {
      const result = await runNodeTests();
      return sendJson(res, 200, result);
    }

    if (req.method === "POST" && pathname === "/api/playground/auth") {
      const body = await readJsonBody(req);
      const rolePermissions = {
        admin: ["*"],
        editor: ["posts:read", "posts:write", "posts:publish"],
        user: ["posts:read"],
      };
      const demoSecret = "seip-playground-demo-secret-32chars!";
      const role = String(body.role || "editor");
      const permission = String(body.permission || "posts:publish");
      const token = Auth.generateToken({ sub: "usr_42", role }, demoSecret, "15m");
      const verified = Auth.verifyToken(token, demoSecret);
      const safeUrl = Auth.safeRedirect(body.url, "/dashboard");
      return sendJson(res, 200, {
        inputUrl: body.url,
        safeRedirect: safeUrl,
        blocked: safeUrl === "/dashboard" && body.url !== "/dashboard",
        rbac: {
          user: { sub: verified.sub, role: verified.role },
          hasAdminRole: Auth.hasRole(verified, "admin"),
          hasEditorOrAdmin: Auth.hasRole(verified, ["admin", "editor"]),
          canPermission: { permission, allowed: Auth.can(verified, permission, rolePermissions) },
        },
        tokenPreview: `${token.slice(0, 32)}...`,
      });
    }

    if (req.method === "POST" && pathname === "/api/playground/validate") {
      const body = await readJsonBody(req);
      const v = new Validator({
        name: { required: true, alpha: true, trim: true, min: 2, max: 40 },
        email: { required: true, email: true, trim: true },
        age: { required: true, number: true, coerce: true, min: 1, max: 120 },
        date: { required: true, date: true },
        bio: { max: 25, xss: true, trim: true },
        active: { boolean: true, coerce: true },
      });
      const result = await v.validate(body, "es");
      return sendJson(res, 200, result);
    }

    if (req.method === "POST" && pathname === "/api/playground/cron") {
      const body = await readJsonBody(req);
      const expr = String(body.expression || "").trim();
      const count = Math.min(10, Math.max(1, Number(body.count) || 5));
      if (!Cron.validate(expr)) {
        let error = "Expresión cron inválida";
        try {
          Cron.parse(expr);
        } catch (err) {
          error = err.message;
        }
        return sendJson(res, 200, { valid: false, expression: expr, error, nextRuns: [] });
      }
      const runs = Cron.nextRuns(expr, count).map((d) => d.toISOString());
      return sendJson(res, 200, { valid: true, expression: expr, nextRuns: runs });
    }

    if (req.method === "POST" && pathname === "/api/playground/table") {
      const body = await readJsonBody(req);
      const params = new URLSearchParams();
      if (body.q) params.set("q", String(body.q));
      if (body.sort) params.set("sort", String(body.sort));
      if (body.dir) params.set("dir", String(body.dir));
      if (body.role) params.set("f_role", String(body.role));
      if (body.active) params.set("f_active", String(body.active));

      const opts = {
        table: "users",
        searchable: ["name", "email"],
        sortable: ["name", "email", "created_at"],
        filterable: ["role", "active"],
        defaultSort: "created_at",
        defaultDir: "desc",
        dialect: ["sqlite", "postgres", "mysql"].includes(body.dialect) ? body.dialect : "sqlite",
        schema: { active: { type: "boolean" } },
      };
      const parsed = TableQuery.parse(params, opts);
      const built = TableQuery.build(parsed, opts);
      return sendJson(res, 200, { dialect: opts.dialect, parsed, built });
    }

    return sendJson(res, 404, { error: "Not Found" });
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || "Bad Request" });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`@seip/nextjs playground running on http://localhost:${PORT}`);
});
