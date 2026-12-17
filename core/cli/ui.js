import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import colors from "../util/colors.js";

const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "ui");

/**
 * Configurable shadcn-style color presets for `ui/theme.css`.
 * Passed via `npx seip init --theme=<name>` or `npx seip make:ui --theme=<name>`,
 * or switched at runtime via `<html data-theme="<name>">`.
 */
export const UI_THEMES = {
  zinc: {
    label: "Zinc (monocromo shadcn)",
    light: { primary: "#18181b", primaryFg: "#fafafa", ring: "#18181b" },
    dark: { primary: "#fafafa", primaryFg: "#18181b", ring: "#d4d4d8" },
  },
  slate: {
    label: "Slate",
    light: { primary: "#0f172a", primaryFg: "#f8fafc", ring: "#0f172a" },
    dark: { primary: "#f8fafc", primaryFg: "#0f172a", ring: "#cbd5e1" },
  },
  green: {
    label: "Green",
    light: { primary: "#16a34a", primaryFg: "#ffffff", ring: "#16a34a" },
    dark: { primary: "#22c55e", primaryFg: "#052e16", ring: "#22c55e" },
  },
  emerald: {
    label: "Emerald",
    light: { primary: "#059669", primaryFg: "#ffffff", ring: "#059669" },
    dark: { primary: "#10b981", primaryFg: "#022c22", ring: "#10b981" },
  },
  teal: {
    label: "Teal",
    light: { primary: "#0d9488", primaryFg: "#ffffff", ring: "#0d9488" },
    dark: { primary: "#14b8a6", primaryFg: "#042f2e", ring: "#14b8a6" },
  },
  blue: {
    label: "Blue",
    light: { primary: "#2563eb", primaryFg: "#ffffff", ring: "#2563eb" },
    dark: { primary: "#3b82f6", primaryFg: "#ffffff", ring: "#60a5fa" },
  },
  indigo: {
    label: "Indigo",
    light: { primary: "#4f46e5", primaryFg: "#ffffff", ring: "#4f46e5" },
    dark: { primary: "#6366f1", primaryFg: "#ffffff", ring: "#818cf8" },
  },
  violet: {
    label: "Violet",
    light: { primary: "#7c3aed", primaryFg: "#ffffff", ring: "#7c3aed" },
    dark: { primary: "#8b5cf6", primaryFg: "#ffffff", ring: "#a78bfa" },
  },
  rose: {
    label: "Rose",
    light: { primary: "#e11d48", primaryFg: "#ffffff", ring: "#e11d48" },
    dark: { primary: "#f43f5e", primaryFg: "#ffffff", ring: "#fb7185" },
  },
  amber: {
    label: "Amber",
    light: { primary: "#d97706", primaryFg: "#ffffff", ring: "#d97706" },
    dark: { primary: "#f59e0b", primaryFg: "#451a03", ring: "#fbbf24" },
  },
  orange: {
    label: "Orange",
    light: { primary: "#ea580c", primaryFg: "#ffffff", ring: "#ea580c" },
    dark: { primary: "#f97316", primaryFg: "#431407", ring: "#fb923c" },
  },
};

export const UI_THEME_NAMES = Object.keys(UI_THEMES);

function replaceThemeBlock(css, marker, tokens, indent) {
  const start = `/* @seip-theme-${marker}-start */`;
  const end = `/* @seip-theme-${marker}-end */`;
  const escapedStart = start.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const escapedEnd = end.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`${escapedStart}[\\s\\S]*?${escapedEnd}`);
  const block = [
    start,
    `${indent}--ui-primary: ${tokens.primary};`,
    `${indent}--ui-primary-fg: ${tokens.primaryFg};`,
    `${indent}--ui-ring: ${tokens.ring};`,
    `${indent}${end}`,
  ].join("\n");
  return re.test(css) ? css.replace(re, block) : css;
}

/**
 * Bakes a color preset from `UI_THEMES` as the default `:root` / `.dark` palette in `theme.css`.
 * @param {string} cssContent
 * @param {string} [themeName="zinc"]
 */
export function applyThemePreset(cssContent, themeName = "zinc") {
  const key = String(themeName || "zinc").trim().toLowerCase();
  const preset = UI_THEMES[key];
  if (!preset) {
    throw new Error(`Tema desconocido: '${themeName}'. Temas disponibles: ${UI_THEME_NAMES.join(", ")}.`);
  }
  if (key === "zinc") return cssContent;
  let out = replaceThemeBlock(cssContent, "light", preset.light, "  ");
  out = replaceThemeBlock(out, "dark", preset.dark, "  ");
  out = replaceThemeBlock(out, "dark-auto", preset.dark, "    ");
  return out;
}

/**
 * Component registry: file + internal dependencies (copied automatically).
 * Styled with Tailwind CSS v4 (shadcn-style semantic tokens, zero external UI packages).
 * `client: true` = has "use client" (hooks/state); the rest are server-safe.
 */
export const UI_COMPONENTS = {
  utils: { file: "utils.js", deps: [], description: "cn(), errorFor(), focusRing, lockBodyScroll()" },
  spinner: { file: "spinner.jsx", deps: ["utils"], description: "Indicador de carga SVG" },
  skeleton: { file: "skeleton.jsx", deps: ["utils"], description: "Skeleton y SkeletonText (loading.js)" },
  button: { file: "button.jsx", deps: ["utils", "spinner"], description: "Button shadcn + buttonClasses() para <Link>" },
  input: { file: "input.jsx", deps: ["utils"], description: "Field, Input (con toggle de contraseña), Textarea" },
  select: { file: "select.jsx", deps: ["utils", "input"], description: "Select nativo accesible" },
  checkbox: { file: "checkbox.jsx", deps: ["utils"], description: "Checkbox, Radio, Switch" },
  card: { file: "card.jsx", deps: ["utils"], description: "Card, CardHeader, CardTitle, CardDescription, CardBody, CardFooter, StatCard" },
  badge: { file: "badge.jsx", deps: ["utils"], description: "Badge pill de estado" },
  alert: { file: "alert.jsx", deps: ["utils"], description: "Alert / banner inline" },
  "empty-state": { file: "empty-state.jsx", deps: ["utils"], description: "Estado vacío / sin resultados" },
  tooltip: { file: "tooltip.jsx", deps: ["utils"], description: "Tooltip solo CSS" },
  accordion: { file: "accordion.jsx", deps: ["utils"], description: "Accordion con <details> (sin JS)" },
  tabs: { file: "tabs.jsx", deps: ["utils"], client: true, description: "Tabs accesibles (teclado)" },
  dropdown: { file: "dropdown.jsx", deps: ["utils"], client: true, description: "Menú desplegable de acciones" },
  pagination: { file: "pagination.jsx", deps: ["utils"], client: true, description: "Paginación (callbacks o links)" },
  modal: { file: "modal.jsx", deps: ["utils", "button"], client: true, description: "Modal nativo (<dialog>), useDisclosure, ConfirmProvider/useConfirm" },
  drawer: { file: "drawer.jsx", deps: ["utils"], client: true, description: "Drawer lateral / bottom sheet (<dialog>)" },
  toast: { file: "toast.jsx", deps: ["utils"], client: true, description: "ToastProvider, useToast, toast()" },
  provider: { file: "provider.jsx", deps: ["toast", "modal"], client: true, description: "UIProvider (toasts + confirm)" },
  datatable: {
    file: "datatable.jsx",
    deps: ["utils", "input", "select", "button", "pagination", "skeleton", "empty-state", "spinner", "dropdown", "modal", "toast"],
    client: true,
    description: "DataTable responsive: búsqueda, filtros, orden, paginación, selección, CSV",
  },
  carousel: { file: "carousel.jsx", deps: ["utils"], client: true, description: "Carousel con scroll-snap, autoplay y dots" },
  "file-upload": { file: "file-upload.jsx", deps: ["utils", "input"], client: true, description: "Dropzone con previews (Server Actions)" },
  "theme-toggle": { file: "theme-toggle.jsx", deps: ["utils"], client: true, description: "ThemeToggle + useTheme + anti-FOUC (.dark/.light)" },
  combobox: { file: "combobox.jsx", deps: ["utils", "input"], client: true, description: "Select buscable accesible con navegación por teclado" },
  command: { file: "command.jsx", deps: ["utils"], client: true, description: "CommandPalette (Ctrl+K / Cmd+K) con diálogo nativo y grupos" },
};

const ALIASES = {
  snackbar: "toast",
  toasts: "toast",
  confirm: "provider",
  dialog: "modal",
  sheet: "drawer",
  table: "datatable",
  "data-table": "datatable",
  textarea: "input",
  field: "input",
  switch: "checkbox",
  radio: "checkbox",
  upload: "file-upload",
  dropzone: "file-upload",
  menu: "dropdown",
  emptystate: "empty-state",
  empty: "empty-state",
  theme: "theme-toggle",
  darkmode: "theme-toggle",
  autocomplete: "combobox",
  cmdk: "command",
  "command-palette": "command",
};

function resolve(names) {
  const out = new Set();
  const visit = (name) => {
    const key = ALIASES[name] || name;
    const entry = UI_COMPONENTS[key];
    if (!entry) throw new Error(`Componente desconocido: '${name}'. Usa 'make:ui --list' para ver la lista.`);
    if (out.has(key)) return;
    entry.deps.forEach(visit);
    out.add(key);
  };
  names.forEach(visit);
  return [...out];
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return null;
  }
}

/**
 * True for the untouched globals.css that create-next-app generates (with or without Tailwind).
 * Its body/background rules override our `--color-surface` / `--color-fg` tokens, so it is
 * backed up and replaced cleanly with `@import "tailwindcss";` + `@import "../ui/theme.css";`.
 */
export function isCreateNextAppGlobals(css) {
  return (
    /--background:\s*#ffffff/i.test(css) &&
    /--foreground:\s*#171717/i.test(css) &&
    /background:\s*var\(--background\)/.test(css)
  );
}

function findGlobalCss(cwd) {
  const candidates = ["src/app/globals.css", "app/globals.css", "src/styles/globals.css", "styles/globals.css"];
  return candidates.map((c) => path.join(cwd, c)).find((f) => fs.existsSync(f)) || null;
}

/** Creates postcss.config.mjs for Tailwind CSS v4 when no PostCSS config exists yet. */
export function ensurePostcssConfig(cwd) {
  const candidates = ["postcss.config.mjs", "postcss.config.js", "postcss.config.cjs"];
  const existing = candidates.find((c) => fs.existsSync(path.join(cwd, c)));
  if (existing) return { status: "exists", file: existing };

  const file = "postcss.config.mjs";
  fs.writeFileSync(
    path.join(cwd, file),
    `const config = {\n  plugins: {\n    "@tailwindcss/postcss": {},\n  },\n};\n\nexport default config;\n`,
    "utf8"
  );
  return { status: "created", file };
}

/** Rewrites <dir>/index.js so it only re-exports the components present in the folder. */
function writeBarrel(targetDir) {
  const lines = ['// Barrel: import { Button, Input, DataTable } from "@/ui";', "// Regenerated by `npx seip make:ui`."];
  for (const [, entry] of Object.entries(UI_COMPONENTS)) {
    if (fs.existsSync(path.join(targetDir, entry.file))) {
      lines.push(`export * from "./${entry.file.replace(/\.(jsx?|tsx?)$/, "")}";`);
    }
  }
  fs.writeFileSync(path.join(targetDir, "index.js"), lines.join("\n") + "\n", "utf8");
}

/**
 * Copies UI components (Tailwind CSS v4 shadcn-style) into the project so they can be edited freely.
 * @param {string[]} names Components to copy (empty = all).
 * @param {{dir?: string, force?: boolean, list?: boolean, cwd?: string, silent?: boolean, theme?: string}} [options]
 * @returns {{dir: string, copied: string[], skipped: string[], theme: string, globalCss: string|null, globalCssStatus: string, postcssConfig: object}}
 */
export function makeUi(names = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  const log = options.silent ? () => {} : console.log;
  const theme = String(options.theme || "zinc").trim().toLowerCase();

  if (options.list) {
    log(colors.bold("\nComponentes disponibles (Tailwind CSS v4 · shadcn-style):\n"));
    for (const [name, entry] of Object.entries(UI_COMPONENTS)) {
      if (name === "utils") continue;
      log(`  ${colors.green(name.padEnd(13))} ${entry.client ? colors.yellow("client") : colors.cyan("server")}  ${colors.gray(entry.description)}`);
    }
    log(colors.bold("\nTemas (--theme=<nombre>):\n"));
    for (const [key, preset] of Object.entries(UI_THEMES)) {
      log(`  ${colors.green(key.padEnd(13))} ${colors.gray(preset.label)}`);
    }
    log(colors.gray(`\n  Alias: ${Object.keys(ALIASES).join(", ")}\n`));
    return { dir: null, copied: [], skipped: [], theme };
  }

  if (!UI_THEMES[theme]) {
    throw new Error(`Tema desconocido: '${options.theme}'. Temas disponibles: ${UI_THEME_NAMES.join(", ")}.`);
  }

  const targetDir = path.resolve(cwd, options.dir || (fs.existsSync(path.join(cwd, "src")) ? "src/ui" : "ui"));
  const keys = resolve(names.length ? names : Object.keys(UI_COMPONENTS));
  fs.mkdirSync(targetDir, { recursive: true });

  const copied = [];
  const skipped = [];
  const files = ["theme.css", ...keys.map((k) => UI_COMPONENTS[k].file)];
  for (const file of files) {
    const dest = path.join(targetDir, file);
    if (fs.existsSync(dest) && !options.force) {
      skipped.push(file);
      continue;
    }
    if (file === "theme.css") {
      const rawTheme = fs.readFileSync(path.join(TEMPLATE_DIR, file), "utf8");
      fs.writeFileSync(dest, applyThemePreset(rawTheme, theme), "utf8");
    } else {
      fs.copyFileSync(path.join(TEMPLATE_DIR, file), dest);
    }
    copied.push(file);
  }
  writeBarrel(targetDir);

  const rel = path.relative(cwd, targetDir).split(path.sep).join("/") || ".";
  log(colors.bold.green(`\n[OK] UI (Tailwind CSS v4 · tema '${theme}') en ./${rel}/`));
  if (copied.length) log(colors.gray(`  Copiados: ${copied.join(", ")}`));
  if (skipped.length) log(colors.yellow(`  Ya existían (no se tocaron, usa --force para reemplazar): ${skipped.join(", ")}`));

  // Ensure postcss.config.mjs exists for Tailwind v4
  const postcssConfig = ensurePostcssConfig(cwd);
  if (postcssConfig.status === "created") {
    log(colors.gray(`  ${postcssConfig.file}: creado para @tailwindcss/postcss`));
  }

  // Tailwind v4 package checks (already included by create-next-app)
  const pkg = readJson(path.join(cwd, "package.json")) || {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const missing = [];
  if (!deps.tailwindcss) missing.push("tailwindcss");
  if (!deps["@tailwindcss/postcss"]) missing.push("@tailwindcss/postcss");
  if (missing.length > 0) {
    log(colors.yellow(`\n[!] Faltan paquetes de Tailwind CSS v4 (${missing.join(", ")}). Instálalos:`));
    log(colors.white(`    npm install -D ${missing.join(" ")}`));
  }

  // Import tailwindcss + theme.css in the global stylesheet
  const globalCss = findGlobalCss(cwd);
  let globalCssStatus = globalCss ? "ok" : "missing";
  const twImport = '@import "tailwindcss";';

  if (globalCss) {
    let css = fs.readFileSync(globalCss, "utf8");
    let themeRel = path.relative(path.dirname(globalCss), path.join(targetDir, "theme.css")).split(path.sep).join("/");
    if (!themeRel.startsWith(".")) themeRel = `./${themeRel}`;
    const themeImport = `@import "${themeRel}";`;

    let changed = false;
    if (isCreateNextAppGlobals(css)) {
      const bak = `${globalCss}.bak`;
      if (!fs.existsSync(bak)) fs.writeFileSync(bak, css, "utf8");
      css = `${twImport}\n${themeImport}\n`;
      changed = true;
      globalCssStatus = "reset";
      log(colors.gray(`  ${path.relative(cwd, globalCss).split(path.sep).join("/")}: reemplazado el CSS de ejemplo de create-next-app (respaldo en .bak)`));
    } else {
      const toPrepend = [];
      if (!/@import\s+["']tailwindcss["']/.test(css)) toPrepend.push(twImport);
      if (!css.includes("theme.css")) toPrepend.push(themeImport);
      if (toPrepend.length > 0) {
        css = `${toPrepend.join("\n")}\n${css.trimStart()}`;
        changed = true;
      }
    }

    if (changed) {
      if (globalCssStatus !== "reset") globalCssStatus = "patched";
      fs.writeFileSync(globalCss, css, "utf8");
      log(colors.gray(`  ${path.relative(cwd, globalCss).split(path.sep).join("/")}: configurado Tailwind CSS v4 + theme.css`));
    }
  } else {
    log(colors.yellow("\n[!] No encontré globals.css. En tu CSS global agrega:"));
    log(colors.white(`    ${twImport}`));
    log(colors.white(`    @import "<ruta>/${path.basename(targetDir)}/theme.css";`));
  }

  log(colors.bold("\nSiguientes pasos:"));
  if (keys.includes("provider") || keys.includes("toast")) {
    log(colors.white("  1. En app/layout.js envuelve la app:"));
    log(colors.gray('       import { UIProvider } from "@/ui/provider";'));
    log(colors.gray('       import { THEME_INIT_SCRIPT } from "@/ui/theme-toggle";'));
    log(colors.gray('       <html lang="es" suppressHydrationWarning><head><script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} /></head>'));
    log(colors.gray("       <body><UIProvider>{children}</UIProvider></body></html>"));
  }
  log(colors.white('  2. Importa: import { Button, Input, DataTable } from "@/ui";'));
  log(colors.white(`  3. Cambia el color en tiempo real con <html data-theme="..."> o edita ${rel}/theme.css.\n`));

  return {
    dir: targetDir,
    copied,
    skipped,
    theme,
    globalCss: globalCss ? path.relative(cwd, globalCss).split(path.sep).join("/") : null,
    globalCssStatus,
    postcssConfig,
  };
}

export default makeUi;
