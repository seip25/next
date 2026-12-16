import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import colors from "../util/colors.js";

const TEMPLATE_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "ui");

/**
 * Component registry: file + internal dependencies (copied automatically).
 * Styled with Bootstrap 5.3 + @seip/bootstrap-material (zero Tailwind dependency).
 * `client: true` = has "use client" (hooks/state); the rest are server-safe.
 */
/** Minimum @seip/bootstrap-material with tonal, outlined and flat-secondary buttons. */
export const MIN_BOOTSTRAP_MATERIAL = "1.0.1";
export const BOOTSTRAP_MATERIAL_SPEC = `@seip/bootstrap-material@^${MIN_BOOTSTRAP_MATERIAL}`;

/**
 * Material Design fonts served from node_modules (bundled by Next.js): they work offline and in the
 * desktop app, unlike the Google Fonts CDN (without it Material Icons render as plain text).
 */
export const FONT_PACKAGES = ["@fontsource/roboto", "material-icons"];
export const FONT_IMPORTS = [
  '@import "@fontsource/roboto/300.css";',
  '@import "@fontsource/roboto/400.css";',
  '@import "@fontsource/roboto/500.css";',
  '@import "@fontsource/roboto/700.css";',
  '@import "material-icons/iconfont/filled.css";',
];
/** Packages from FONT_PACKAGES missing in package.json. */
export const missingFontPackages = (deps = {}) => FONT_PACKAGES.filter((name) => !deps[name]);

function versionLt(a, b) {
  const pa = String(a).split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split(/[.+-]/).map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) < (pb[i] || 0);
  }
  return false;
}

/** Installed @seip/bootstrap-material version, or null when it is not installed. */
export function installedBootstrapMaterialVersion(cwd) {
  try {
    return JSON.parse(fs.readFileSync(path.join(cwd, "node_modules", "@seip", "bootstrap-material", "package.json"), "utf8")).version || null;
  } catch {
    return null;
  }
}

/** True when an installed @seip/bootstrap-material is older than MIN_BOOTSTRAP_MATERIAL. */
export function bootstrapMaterialOutdated(cwd) {
  const v = installedBootstrapMaterialVersion(cwd);
  return Boolean(v && versionLt(v, MIN_BOOTSTRAP_MATERIAL));
}

export const UI_COMPONENTS = {
  utils: { file: "utils.js", deps: [], description: "cn(), errorFor(), lockBodyScroll()" },
  spinner: { file: "spinner.jsx", deps: ["utils"], description: "Indicador de carga (Bootstrap spinner)" },
  skeleton: { file: "skeleton.jsx", deps: ["utils"], description: "Skeleton y SkeletonText (loading.js)" },
  button: { file: "button.jsx", deps: ["utils", "spinner"], description: "Button Material + buttonClasses() para <Link>" },
  input: { file: "input.jsx", deps: ["utils"], description: "Field, Input (standard / material), Textarea" },
  select: { file: "select.jsx", deps: ["utils", "input"], description: "Select nativo (Bootstrap form-select)" },
  checkbox: { file: "checkbox.jsx", deps: ["utils"], description: "Checkbox, Radio, Switch Material" },
  card: { file: "card.jsx", deps: ["utils"], description: "Card Material, CardHeader, CardBody, CardFooter, StatCard" },
  badge: { file: "badge.jsx", deps: ["utils"], description: "Badge pill de estado" },
  alert: { file: "alert.jsx", deps: ["utils"], description: "Alert Material / banner inline" },
  "empty-state": { file: "empty-state.jsx", deps: ["utils"], description: "Estado vacío / sin resultados" },
  tooltip: { file: "tooltip.jsx", deps: ["utils"], description: "Tooltip solo CSS" },
  accordion: { file: "accordion.jsx", deps: ["utils"], description: "Accordion con <details> (sin JS)" },
  tabs: { file: "tabs.jsx", deps: ["utils"], client: true, description: "Tabs Material accesibles (teclado)" },
  dropdown: { file: "dropdown.jsx", deps: ["utils"], client: true, description: "Menú desplegable elevado de acciones" },
  pagination: { file: "pagination.jsx", deps: ["utils"], client: true, description: "Paginación Bootstrap (callbacks o links)" },
  modal: { file: "modal.jsx", deps: ["utils", "button"], client: true, description: "Modal Material, useDisclosure, ConfirmProvider/useConfirm" },
  drawer: { file: "drawer.jsx", deps: ["utils"], client: true, description: "Drawer lateral / bottom sheet" },
  toast: { file: "toast.jsx", deps: ["utils"], client: true, description: "ToastProvider, useToast, useSnackbar (MDL snackbar), toast()" },
  provider: { file: "provider.jsx", deps: ["toast", "modal"], client: true, description: "UIProvider (toasts + snackbar + confirm + MDL ripple)" },
  datatable: {
    file: "datatable.jsx",
    deps: ["utils", "input", "select", "button", "pagination", "skeleton", "empty-state", "spinner", "dropdown", "modal", "toast"],
    client: true,
    description: "DataTable Material responsive: búsqueda, filtros, orden, paginación, selección, CSV",
  },
  carousel: { file: "carousel.jsx", deps: ["utils"], client: true, description: "Carousel con scroll-snap, autoplay y dots" },
  "file-upload": { file: "file-upload.jsx", deps: ["utils", "input"], client: true, description: "Dropzone con previews (Server Actions)" },
  "theme-toggle": { file: "theme-toggle.jsx", deps: ["utils"], client: true, description: "ThemeToggle + useTheme + anti-FOUC (data-bs-theme light/dark/auto)" },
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
 * Its body/background rules follow the OS color scheme and override Bootstrap Material's theme
 * (black page in light mode, Arial font, links without color), so it is replaced instead of extended.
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

/** Rewrites <dir>/index.js so it only re-exports the components present in the folder. */
function writeBarrel(targetDir) {
  const lines = ["// Barrel: import { Button, Input, DataTable } from \"@/ui\";", "// Regenerated by `npx seip make:ui`."];
  for (const [, entry] of Object.entries(UI_COMPONENTS)) {
    if (fs.existsSync(path.join(targetDir, entry.file))) {
      lines.push(`export * from "./${entry.file.replace(/\.(jsx?|tsx?)$/, "")}";`);
    }
  }
  fs.writeFileSync(path.join(targetDir, "index.js"), lines.join("\n") + "\n", "utf8");
}

/**
 * Copies UI components (Bootstrap 5.3 + @seip/bootstrap-material) into the project so they can be edited freely.
 * @param {string[]} names Components to copy (empty = all).
 * @param {{dir?: string, force?: boolean, list?: boolean, cwd?: string, silent?: boolean}} [options]
 * @returns {{dir: string, copied: string[], skipped: string[]}}
 */
export function makeUi(names = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  const log = options.silent ? () => {} : console.log;

  if (options.list) {
    log(colors.bold("\nComponentes disponibles (Bootstrap 5.3 + @seip/bootstrap-material):\n"));
    for (const [name, entry] of Object.entries(UI_COMPONENTS)) {
      if (name === "utils") continue;
      log(`  ${colors.green(name.padEnd(13))} ${entry.client ? colors.yellow("client") : colors.cyan("server")}  ${colors.gray(entry.description)}`);
    }
    log(colors.gray(`\n  Alias: ${Object.keys(ALIASES).join(", ")}\n`));
    return { dir: null, copied: [], skipped: [] };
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
    fs.copyFileSync(path.join(TEMPLATE_DIR, file), dest);
    copied.push(file);
  }
  writeBarrel(targetDir);

  const rel = path.relative(cwd, targetDir).split(path.sep).join("/") || ".";
  log(colors.bold.green(`\n[OK] UI (Bootstrap 5.3 + @seip/bootstrap-material) en ./${rel}/`));
  if (copied.length) log(colors.gray(`  Copiados: ${copied.join(", ")}`));
  if (skipped.length) log(colors.yellow(`  Ya existían (no se tocaron, usa --force para reemplazar): ${skipped.join(", ")}`));

  // Bootstrap 5.3 + @seip/bootstrap-material checks
  const pkg = readJson(path.join(cwd, "package.json")) || {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const missing = [];
  if (!deps.bootstrap) missing.push("bootstrap");
  if (!deps["@seip/bootstrap-material"] || bootstrapMaterialOutdated(cwd)) missing.push(BOOTSTRAP_MATERIAL_SPEC);
  missing.push(...missingFontPackages(deps));
  if (missing.length > 0) {
    log(colors.yellow(`\n[!] Faltan paquetes de estilos (${missing.join(", ")}). Instálalos:`));
    log(colors.white(`    npm install ${missing.join(" ")}`));
  }

  // Import Bootstrap + @seip/bootstrap-material + theme.css in the global stylesheet
  const globalCss = findGlobalCss(cwd);
  let globalCssStatus = globalCss ? "ok" : "missing";
  const bsImport = '@import "bootstrap/dist/css/bootstrap.min.css";';
  const mdlImport = '@import "@seip/bootstrap-material/css/min";';

  if (globalCss) {
    let css = fs.readFileSync(globalCss, "utf8");
    let themeRel = path.relative(path.dirname(globalCss), path.join(targetDir, "theme.css")).split(path.sep).join("/");
    if (!themeRel.startsWith(".")) themeRel = `./${themeRel}`;
    const themeImport = `@import "${themeRel}";`;

    let changed = false;
    if (isCreateNextAppGlobals(css)) {
      const bak = `${globalCss}.bak`;
      if (!fs.existsSync(bak)) fs.writeFileSync(bak, css, "utf8");
      css = "";
      changed = true;
      globalCssStatus = "reset";
      log(colors.gray(`  ${path.relative(cwd, globalCss).split(path.sep).join("/")}: reemplazado el CSS de ejemplo de create-next-app (respaldo en .bak)`));
    }
    // Remove legacy Tailwind import if present
    if (/@import\s+["']tailwindcss["'];?/.test(css)) {
      css = css.replace(/@import\s+["']tailwindcss["'];?\r?\n?/g, "");
      changed = true;
    }

    const headerImports = [];
    if (!css.includes("bootstrap/dist/css/bootstrap")) headerImports.push(bsImport);
    if (!css.includes("@seip/bootstrap-material")) headerImports.push(mdlImport);
    // Fonts go first: @import must precede every other rule.
    const fontImports = FONT_IMPORTS.filter((imp) => !css.includes(imp.slice(9, -2)));
    if (!css.includes("theme.css")) headerImports.push(themeImport);
    headerImports.unshift(...fontImports);

    if (headerImports.length > 0) {
      css = `${headerImports.join("\n")}\n${css.trimStart()}`;
      changed = true;
    }

    if (changed) {
      if (globalCssStatus !== "reset") globalCssStatus = "patched";
      fs.writeFileSync(globalCss, css, "utf8");
      log(colors.gray(`  ${path.relative(cwd, globalCss).split(path.sep).join("/")}: configurado Bootstrap 5.3 + @seip/bootstrap-material + Roboto/Material Icons + theme.css`));
    }
  } else {
    log(colors.yellow("\n[!] No encontré globals.css. En tu CSS global agrega:"));
    log(colors.white(`    ${bsImport}`));
    log(colors.white(`    ${mdlImport}`));
    for (const imp of FONT_IMPORTS) log(colors.white(`    ${imp}`));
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
  log(colors.white("  3. Personaliza colores en theme.css (--mdl-primary, --mdl-accent, ...).\n"));

  return {
    dir: targetDir,
    copied,
    skipped,
    globalCss: globalCss ? path.relative(cwd, globalCss).split(path.sep).join("/") : null,
    globalCssStatus,
  };
}

export default makeUi;
