/**
 * Escapes HTML special characters to prevent XSS.
 * @param {string} value
 * @returns {string}
 */
export function escapeXss(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#x27;")
    .replace(/\//g, "&#x2F;");
}

const messages_default = {
  es: {
    required: (f) => `El campo ${f} es obligatorio`,
    min: (f, n) => `El campo ${f} debe tener al menos ${n} caracteres`,
    max: (f, n) => `El campo ${f} no puede tener más de ${n} caracteres`,
    minValue: (f, n) => `El campo ${f} debe ser mayor o igual a ${n}`,
    maxValue: (f, n) => `El campo ${f} debe ser menor o igual a ${n}`,
    email: (f) => `El campo ${f} debe ser un email válido`,
    number: (f) => `El campo ${f} debe ser numérico`,
    alpha: (f) => `El campo ${f} solo puede contener letras`,
    alphanumeric: (f) => `El campo ${f} solo puede contener letras y números`,
    boolean: (f) => `El campo ${f} debe ser verdadero o falso`,
    date: (f) => `El campo ${f} debe ser una fecha válida`,
    url: (f) => `El campo ${f} debe ser una URL válida`,
    in: (f, v) => `El campo ${f} debe ser uno de: ${v.join(", ")}`,
    equals: (f, v) => `El campo ${f} debe ser igual a ${v}`,
    password: () => `La contraseña debe tener mayúsculas, minúsculas y números`,
    pattern: (f) => `El campo ${f} no cumple el patrón requerido`,
  },
  en: {
    required: (f) => `${f} is required`,
    min: (f, n) => `${f} must be at least ${n} characters`,
    max: (f, n) => `${f} must be at most ${n} characters`,
    minValue: (f, n) => `${f} must be greater than or equal to ${n}`,
    maxValue: (f, n) => `${f} must be less than or equal to ${n}`,
    email: (f) => `${f} must be a valid email`,
    number: (f) => `${f} must be numeric`,
    alpha: (f) => `${f} must contain only letters`,
    alphanumeric: (f) => `${f} must contain only letters and numbers`,
    boolean: (f) => `${f} must be true or false`,
    date: (f) => `${f} must be a valid date`,
    url: (f) => `${f} must be a valid URL`,
    in: (f, v) => `${f} must be one of: ${v.join(", ")}`,
    equals: (f, v) => `${f} must equal ${v}`,
    password: () => `Password must contain uppercase, lowercase and numbers`,
    pattern: (f) => `${f} does not match the required pattern`,
  },
  pt: {
    required: (f) => `O campo ${f} é obrigatório`,
    min: (f, n) => `O campo ${f} deve ter pelo menos ${n} caracteres`,
    max: (f, n) => `O campo ${f} não pode ter mais de ${n} caracteres`,
    minValue: (f, n) => `O campo ${f} deve ser maior ou igual a ${n}`,
    maxValue: (f, n) => `O campo ${f} deve ser menor ou igual a ${n}`,
    email: (f) => `O campo ${f} deve ser um email válido`,
    number: (f) => `O campo ${f} deve ser numérico`,
    alpha: (f) => `O campo ${f} só pode conter letras`,
    alphanumeric: (f) => `O campo ${f} só pode conter letras e números`,
    boolean: (f) => `O campo ${f} deve ser verdadeiro ou falso`,
    date: (f) => `O campo ${f} deve ser uma data válida`,
    url: (f) => `O campo ${f} deve ser uma URL válida`,
    in: (f, v) => `O campo ${f} deve ser um de: ${v.join(", ")}`,
    equals: (f, v) => `O campo ${f} deve ser igual a ${v}`,
    password: () => `A senha deve conter maiúsculas, minúsculas e números`,
    pattern: (f) => `O campo ${f} não corresponde ao padrão exigido`,
  },
  br: {
    required: (f) => `O campo ${f} é obrigatório`,
    min: (f, n) => `O campo ${f} deve ter pelo menos ${n} caracteres`,
    max: (f, n) => `O campo ${f} não pode ter mais de ${n} caracteres`,
    minValue: (f, n) => `O campo ${f} deve ser maior ou igual a ${n}`,
    maxValue: (f, n) => `O campo ${f} deve ser menor ou igual a ${n}`,
    email: (f) => `O campo ${f} deve ser um email válido`,
    number: (f) => `O campo ${f} deve ser numérico`,
    alpha: (f) => `O campo ${f} só pode conter letras`,
    alphanumeric: (f) => `O campo ${f} só pode conter letras e números`,
    boolean: (f) => `O campo ${f} deve ser verdadeiro ou falso`,
    date: (f) => `O campo ${f} deve ser uma data válida`,
    url: (f) => `O campo ${f} deve ser uma URL válida`,
    in: (f, v) => `O campo ${f} deve ser um de: ${v.join(", ")}`,
    equals: (f, v) => `O campo ${f} deve ser igual a ${v}`,
    password: () => `A senha deve conter maiúsculas, minúsculas e números`,
    pattern: (f) => `O campo ${f} não corresponde ao padrão exigido`,
  },
  fr: {
    required: (f) => `Le champ ${f} est obligatoire`,
    min: (f, n) => `Le champ ${f} doit contenir au moins ${n} caractères`,
    max: (f, n) => `Le champ ${f} ne peut pas contenir plus de ${n} caractères`,
    minValue: (f, n) => `Le champ ${f} doit être supérieur ou égal à ${n}`,
    maxValue: (f, n) => `Le champ ${f} doit être inférieur ou égal à ${n}`,
    email: (f) => `Le champ ${f} doit être un email valide`,
    number: (f) => `Le champ ${f} doit être numérique`,
    alpha: (f) => `Le champ ${f} ne peut contenir que des lettres`,
    alphanumeric: (f) => `Le champ ${f} ne peut contenir que des lettres et des chiffres`,
    boolean: (f) => `Le champ ${f} doit être vrai ou faux`,
    date: (f) => `Le champ ${f} doit être une date valide`,
    url: (f) => `Le champ ${f} doit être une URL valide`,
    in: (f, v) => `Le champ ${f} doit être l'un de: ${v.join(", ")}`,
    equals: (f, v) => `Le champ ${f} doit être égal à ${v}`,
    password: () => `Le mot de passe doit contenir des majuscules, des minuscules et des chiffres`,
    pattern: (f) => `Le champ ${f} ne correspond pas au modèle requis`,
  },
};

const ISO_DATE_RE =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,6}))?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/;

const DANGEROUS_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const validators = {
  isEmpty: (value) => value === undefined || value === null || value === "",
  isEmail: (value) => typeof value === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value),
  isNumeric: (value) => {
    if (typeof value === "number") return Number.isFinite(value);
    if (typeof value === "string") {
      const trimmed = value.trim();
      return trimmed.length > 0 && Number.isFinite(Number(trimmed));
    }
    return false;
  },
  isAlpha: (value) => typeof value === "string" && /^\p{L}+$/u.test(value),
  isAlphanumeric: (value) => typeof value === "string" && /^[\p{L}\p{N}]+$/u.test(value),
  isBoolean: (value) =>
    value === true ||
    value === false ||
    value === 1 ||
    value === 0 ||
    value === "true" ||
    value === "false" ||
    value === "1" ||
    value === "0" ||
    value === "on" ||
    value === "off",
  isISO8601: (value) => {
    if (value instanceof Date) return !Number.isNaN(value.getTime());
    if (typeof value !== "string") return false;
    const m = ISO_DATE_RE.exec(value.trim());
    if (!m) return false;
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return false;
    // Verify calendar validity (rejects 2026-02-31, 2025-02-29, etc.)
    const check = new Date(Date.UTC(year, month - 1, day));
    if (
      check.getUTCFullYear() !== year ||
      check.getUTCMonth() !== month - 1 ||
      check.getUTCDate() !== day
    ) {
      return false;
    }
    if (m[4] !== undefined) {
      const hour = Number(m[4]);
      const min = Number(m[5]);
      const sec = m[6] !== undefined ? Number(m[6]) : 0;
      if (hour > 23 || min > 59 || sec > 59) return false;
    }
    return !Number.isNaN(Date.parse(value));
  },
  isURL: (value) => {
    if (typeof value !== "string" || value.length > 2048) return false;
    try {
      const url = new URL(value);
      // Only absolute web URLs: blocks javascript:, data:, vbscript:, file:, etc.
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  },
  isLength: (value, { min, max }) => {
    const len = String(value).length;
    if (min !== undefined && len < min) return false;
    if (max !== undefined && len > max) return false;
    return true;
  },
  isIn: (value, values) => values.includes(value),
  equals: (value, comparison) => value === comparison,
  matches: (value, pattern) => {
    if (pattern instanceof RegExp) {
      pattern.lastIndex = 0;
      return pattern.test(String(value));
    }
    return new RegExp(pattern).test(String(value));
  },
};

function coerceBoolean(value) {
  if (value === true || value === 1 || value === "true" || value === "1" || value === "on") return true;
  if (value === false || value === 0 || value === "false" || value === "0" || value === "off") return false;
  return value;
}

/**
 * Universal validation engine for Server Actions, Route Handlers, and FormData.
 */
class Validator {
  constructor(schema = {}, lang_default = "es", messages = null) {
    this.schema = schema || {};
    this.lang_default = lang_default;
    this.messages = messages ? messages : messages_default;
  }

  /**
   * Extracts a plain object from FormData / URLSearchParams, a Web Request
   * (JSON, multipart or urlencoded), an Express-like request ({ body, headers })
   * or a plain object. A plain object with a field named "body" is NOT unwrapped.
   * @param {any} input
   * @returns {Promise<Object>}
   */
  static async readInput(input) {
    if (!input || typeof input !== "object") return {};

    const fromEntries = (iterable) => {
      const out = {};
      for (const [key, val] of iterable.entries()) {
        if (DANGEROUS_KEYS.has(key)) continue;
        if (key in out) {
          out[key] = Array.isArray(out[key]) ? [...out[key], val] : [out[key], val];
        } else {
          out[key] = val;
        }
      }
      return out;
    };

    // FormData or URLSearchParams
    if (typeof input.entries === "function" && typeof input.get === "function") {
      return fromEntries(input);
    }

    // Web Request / NextRequest
    if (typeof input.json === "function" && typeof input.headers?.get === "function") {
      const contentType = String(input.headers.get("content-type") || "").toLowerCase();
      try {
        if (contentType.includes("multipart/form-data") || contentType.includes("application/x-www-form-urlencoded")) {
          return fromEntries(await input.formData());
        }
        const json = await input.json();
        return json && typeof json === "object" && !Array.isArray(json) ? json : {};
      } catch {
        return {};
      }
    }

    // Express / Node-style request: { body, headers, method }
    const looksLikeRequest = "headers" in input && ("method" in input || "url" in input);
    if (looksLikeRequest && input.body && typeof input.body === "object") {
      return { ...input.body };
    }

    return { ...input };
  }

  /**
   * Validates plain objects, FormData, or Request payloads.
   * `data` only contains fields declared in the schema (prevents mass assignment,
   * e.g. a forged "role" field); `raw` keeps the full parsed input.
   * @param {Object|FormData} input
   * @param {string} [langOverride]
   * @returns {Promise<{success: boolean, error: boolean, errors: Array<{field: string, message: string}>, message: string[], data: Object, raw: Object}>}
   */
  async validate(input, langOverride = null) {
    const body = await Validator.readInput(input);
    const lang = langOverride || this.lang_default || "es";
    const msg = this.messages[lang] || this.messages.es || this.messages.en;
    const errors = [];
    const messages = [];
    const sanitizedData = {};
    for (const field of Object.keys(this.schema)) {
      if (Object.prototype.hasOwnProperty.call(body, field)) sanitizedData[field] = body[field];
    }

    for (const [field, config] of Object.entries(this.schema)) {
      let value = sanitizedData[field];

      if (config.trim === true && typeof value === "string") {
        value = value.trim();
        sanitizedData[field] = value;
      }

      if (config.required && validators.isEmpty(value)) {
        const errorMsg = config.messages?.required || msg.required(field);
        messages.push(errorMsg);
        errors.push({ field, message: errorMsg });
        continue;
      }

      if (!validators.isEmpty(value)) {
        const numeric = Boolean(config.number) || typeof value === "number";
        const tooSmall = numeric
          ? config.min !== undefined && validators.isNumeric(value) && Number(value) < config.min
          : config.min !== undefined && !validators.isLength(value, { min: config.min });
        const tooBig = numeric
          ? config.max !== undefined && validators.isNumeric(value) && Number(value) > config.max
          : config.max !== undefined && !validators.isLength(value, { max: config.max });

        if (tooSmall) {
          const errorMsg =
            config.messages?.min || ((numeric && msg.minValue) ? msg.minValue(field, config.min) : msg.min(field, config.min));
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (tooBig) {
          const errorMsg =
            config.messages?.max || ((numeric && msg.maxValue) ? msg.maxValue(field, config.max) : msg.max(field, config.max));
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.email && !validators.isEmail(value)) {
          const errorMsg = config.messages?.email || msg.email(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.number && !validators.isNumeric(value)) {
          const errorMsg = config.messages?.number || msg.number(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.alpha && !validators.isAlpha(value)) {
          const errorMsg = config.messages?.alpha || msg.alpha(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.alphanumeric && !validators.isAlphanumeric(value)) {
          const errorMsg = config.messages?.alphanumeric || msg.alphanumeric(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.boolean && !validators.isBoolean(value)) {
          const errorMsg = config.messages?.boolean || msg.boolean(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.date && !validators.isISO8601(value)) {
          const errorMsg = config.messages?.date || msg.date(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.url && !validators.isURL(value)) {
          const errorMsg = config.messages?.url || msg.url(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.in && !validators.isIn(value, config.in)) {
          const errorMsg = config.messages?.in || msg.in(field, config.in);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (
          config.equals !== undefined &&
          !validators.equals(value, config.equals)
        ) {
          const errorMsg = config.messages?.equals || msg.equals(field, config.equals);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (
          config.password &&
          !validators.matches(value, /^(?=.*[A-Z])(?=.*[a-z])(?=.*\d).{6,}$/)
        ) {
          const errorMsg = config.messages?.password || msg.password(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }
        if (config.pattern && !validators.matches(value, config.pattern)) {
          const errorMsg = config.messages?.pattern || msg.pattern(field);
          messages.push(errorMsg);
          errors.push({ field, message: errorMsg });
        }

        // Optional type coercion after validation passes.
        if (config.coerce === true) {
          if (config.number && validators.isNumeric(value)) {
            value = Number(value);
            sanitizedData[field] = value;
          } else if (config.boolean && validators.isBoolean(value)) {
            value = coerceBoolean(value);
            sanitizedData[field] = value;
          }
        }
      }

      // Run XSS escaping AFTER length/pattern checks so HTML entities don't inflate string length.
      if (config.xss === true && typeof sanitizedData[field] === "string") {
        sanitizedData[field] = escapeXss(sanitizedData[field]);
      }
    }

    if (errors.length > 0) {
      return {
        success: false,
        error: true,
        errors,
        message: messages,
        data: sanitizedData,
        raw: body,
      };
    }

    return {
      success: true,
      error: false,
      errors: [],
      message: [],
      data: sanitizedData,
      raw: body,
    };
  }

  static sanitizeObject(obj) {
    if (typeof obj === "string") return escapeXss(obj);
    if (Array.isArray(obj)) return obj.map((item) => Validator.sanitizeObject(item));
    if (typeof obj === "object" && obj !== null) {
      const sanitized = {};
      for (const key of Object.keys(obj)) {
        if (DANGEROUS_KEYS.has(key)) continue;
        sanitized[key] = Validator.sanitizeObject(obj[key]);
      }
      return sanitized;
    }
    return obj;
  }
}

export { Validator };
export default Validator;
