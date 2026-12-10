import fs from "node:fs";
import path from "node:path";

const GLOBAL_KEY = "__seipI18nState";

function getState() {
  if (!globalThis[GLOBAL_KEY]) {
    globalThis[GLOBAL_KEY] = {
      locale: "es",
      fallbackLocale: "en",
      dictionaries: new Map(),
    };
  }
  return globalThis[GLOBAL_KEY];
}

function getByDotPath(obj, dotPath) {
  if (!obj || typeof obj !== "object") return undefined;
  if (dotPath in obj) return obj[dotPath];
  const parts = String(dotPath).split(".");
  let cur = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== "object") return undefined;
    cur = cur[part];
  }
  return cur;
}

function deepMerge(target, source) {
  const out = { ...(target || {}) };
  for (const [k, v] of Object.entries(source || {})) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object" && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

function interpolate(template, params = {}) {
  if (typeof template !== "string") return String(template ?? "");
  return template.replace(/\{\{\s*([a-zA-Z0-9_.-]+)\s*\}\}|\{\s*([a-zA-Z0-9_.-]+)\s*\}/g, (match, k1, k2) => {
    const key = k1 || k2;
    const val = params && key in params ? params[key] : undefined;
    return val !== undefined && val !== null ? String(val) : match;
  });
}

function normalizeLocale(loc) {
  return String(loc || "").trim().toLowerCase().replace(/_/g, "-");
}

function parseAcceptLanguage(header) {
  if (!header) return [];
  return String(header)
    .split(",")
    .map((part) => {
      const [rawTag, ...params] = part.trim().split(";");
      let q = 1;
      for (const p of params) {
        const m = p.trim().match(/^q=([0-9.]+)$/);
        if (m) q = Number(m[1]) || 0;
      }
      return { tag: normalizeLocale(rawTag), q };
    })
    .filter((item) => item.tag && item.tag !== "*")
    .sort((a, b) => b.q - a.q);
}

export class I18n {
  constructor(options = {}) {
    this.locale = normalizeLocale(options.locale || "es") || "es";
    this.fallbackLocale = normalizeLocale(options.fallbackLocale || "en") || "en";
    this.dictionaries = new Map();
    if (options.messages && typeof options.messages === "object") {
      for (const [loc, dict] of Object.entries(options.messages)) {
        this.register(loc, dict);
      }
    }
  }

  register(locale, messages = {}) {
    const norm = normalizeLocale(locale);
    if (!norm) return this;
    const existing = this.dictionaries.get(norm) || {};
    this.dictionaries.set(norm, deepMerge(existing, messages));
    return this;
  }

  t(key, params = {}, localeOverride = null) {
    const targetLocale = normalizeLocale(localeOverride || this.locale) || this.locale;
    const candidates = [targetLocale];
    if (targetLocale.includes("-")) candidates.push(targetLocale.split("-")[0]);
    if (this.fallbackLocale && !candidates.includes(this.fallbackLocale)) {
      candidates.push(this.fallbackLocale);
    }

    let rawVal;
    for (const loc of candidates) {
      const dict = this.dictionaries.get(loc);
      if (!dict) continue;
      if (params && typeof params.count === "number") {
        const count = params.count;
        const pluralSuffix = count === 0 ? "zero" : count === 1 ? "one" : "other";
        const suffixed = getByDotPath(dict, `${key}_${pluralSuffix}`);
        if (suffixed !== undefined) {
          rawVal = suffixed;
          break;
        }
      }
      const found = getByDotPath(dict, key);
      if (found !== undefined) {
        rawVal = found;
        break;
      }
    }

    if (rawVal === undefined) {
      return String(key);
    }

    if (rawVal && typeof rawVal === "object" && !Array.isArray(rawVal)) {
      const count = typeof params?.count === "number" ? params.count : 1;
      const chosen =
        (count === 0 && rawVal.zero !== undefined ? rawVal.zero : undefined) ??
        (count === 1 && rawVal.one !== undefined ? rawVal.one : undefined) ??
        rawVal.other ??
        rawVal.many ??
        Object.values(rawVal)[0];
      return interpolate(chosen ?? key, params);
    }

    return interpolate(rawVal, params);
  }

  static setLocale(locale) {
    const norm = normalizeLocale(locale);
    if (norm) getState().locale = norm;
    return getState().locale;
  }

  static getLocale() {
    return getState().locale;
  }

  static setFallbackLocale(locale) {
    const norm = normalizeLocale(locale);
    if (norm) getState().fallbackLocale = norm;
    return getState().fallbackLocale;
  }

  static register(locale, messages = {}) {
    const state = getState();
    const norm = normalizeLocale(locale);
    if (!norm) return this;
    const existing = state.dictionaries.get(norm) || {};
    state.dictionaries.set(norm, deepMerge(existing, messages));
    return this;
  }

  static loadDir(dirPath) {
    const absDir = path.resolve(String(dirPath || ""));
    if (!fs.existsSync(absDir)) return [];
    const loaded = [];
    for (const entry of fs.readdirSync(absDir, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      const locale = entry.name.replace(/\.json$/i, "");
      const content = JSON.parse(fs.readFileSync(path.join(absDir, entry.name), "utf8"));
      this.register(locale, content);
      loaded.push(normalizeLocale(locale));
    }
    return loaded;
  }

  static t(key, params = {}, localeOverride = null) {
    const state = getState();
    const inst = new I18n({
      locale: localeOverride || state.locale,
      fallbackLocale: state.fallbackLocale,
    });
    inst.dictionaries = state.dictionaries;
    return inst.t(key, params, localeOverride);
  }

  static createTranslator(locale) {
    return (key, params = {}) => this.t(key, params, locale);
  }

  static detectLocale(requestOrHeaders, supported = ["es", "en"], defaultLocale = "es") {
    const sup = (Array.isArray(supported) ? supported : [supported]).map(normalizeLocale).filter(Boolean);
    const fallback = normalizeLocale(defaultLocale) || sup[0] || "es";
    if (!requestOrHeaders) return fallback;

    const matchSupported = (candidate) => {
      const norm = normalizeLocale(candidate);
      if (!norm) return null;
      if (sup.includes(norm)) return norm;
      const base = norm.split("-")[0];
      if (sup.includes(base)) return base;
      return null;
    };

    // 1. Check query parameter ?lang= / ?locale=
    if (typeof requestOrHeaders.url === "string") {
      try {
        const u = new URL(requestOrHeaders.url, "http://localhost");
        const q = u.searchParams.get("lang") || u.searchParams.get("locale");
        const matched = matchSupported(q);
        if (matched) return matched;
      } catch {
        // ignore invalid url
      }
    }

    const hdrs = requestOrHeaders?.headers || requestOrHeaders;
    const getHeader = (name) =>
      typeof hdrs?.get === "function"
        ? hdrs.get(name)
        : hdrs?.[name] || hdrs?.[name.toLowerCase()] || "";

    // 2. Check cookie locale / NEXT_LOCALE
    const cookieHeader = getHeader("cookie");
    if (cookieHeader) {
      const m = cookieHeader.match(/(?:^|;\s*)(?:locale|NEXT_LOCALE)=([^;]+)/);
      if (m) {
        const matched = matchSupported(decodeURIComponent(m[1]));
        if (matched) return matched;
      }
    }

    // 3. Check Accept-Language
    const accept = getHeader("accept-language");
    for (const { tag } of parseAcceptLanguage(accept)) {
      const matched = matchSupported(tag);
      if (matched) return matched;
    }

    return fallback;
  }

  static clear() {
    const state = getState();
    state.dictionaries.clear();
    state.locale = "es";
    state.fallbackLocale = "en";
  }
}

export default I18n;
