import { createHash } from "node:crypto";
import { RateLimit } from "./ratelimit.js";

/**
 * In-memory cache with LRU eviction and optional TTL for AI responses (Anti-Token-Leak).
 */
class MemoryCache {
  constructor(maxSize = 2000, defaultTtlMs = 0) {
    this.maxSize = maxSize;
    this.defaultTtlMs = defaultTtlMs;
    this.store = new Map();
  }

  get(key) {
    if (!this.store.has(key)) return null;
    const entry = this.store.get(key);
    if (entry.expiresAt && Date.now() >= entry.expiresAt) {
      this.store.delete(key);
      return null;
    }
    // Refresh LRU position
    this.store.delete(key);
    this.store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs = this.defaultTtlMs) {
    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxSize) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) this.store.delete(oldestKey);
    }
    const ttl = Number(ttlMs);
    const expiresAt = Number.isFinite(ttl) && ttl > 0 ? Date.now() + ttl : 0;
    this.store.set(key, { value, expiresAt });
  }

  has(key) {
    return this.get(key) !== null;
  }

  clear() {
    this.store.clear();
  }
}

// Shared across Next.js module instances in the same process.
const defaultMemoryCache = (globalThis.__seip_next_ia_cache ??= new MemoryCache(2000, 24 * 60 * 60 * 1000));

const DEFAULT_TIMEOUT_MS = 30000;
const DEFAULT_MAX_MESSAGE_LENGTH = 2000;
const SUPPORTED_PROVIDERS = new Set(["deepseek", "openai", "claude", "anthropic", "gemini"]);

function cleanKey(raw) {
  return String(raw || "").trim().replace(/^["']|["']$/g, "");
}

function timeoutSignal(options) {
  const ms = Number(options.timeoutMs ?? process.env.AI_TIMEOUT_MS ?? DEFAULT_TIMEOUT_MS);
  return AbortSignal.timeout(Number.isFinite(ms) && ms > 0 ? ms : DEFAULT_TIMEOUT_MS);
}

async function logHttpError(provider, model, response) {
  let body = "";
  try {
    body = (await response.text()).slice(0, 500);
  } catch {}
  console.warn(`[AI WARN] ${provider} model ${model} status ${response.status}:`, body);
}

/** Default model per provider (overridable per call with options.model or via env). */
function defaultModel(provider) {
  switch (provider) {
    case "openai":
      return process.env.OPENAI_MODEL || "gpt-4o-mini";
    case "claude":
    case "anthropic":
      return process.env.ANTHROPIC_MODEL || "claude-haiku-4-5";
    case "gemini":
      return process.env.GEMINI_MODEL || "gemini-2.5-flash";
    default:
      return process.env.DEEPSEEK_MODEL || "deepseek-chat";
  }
}

/**
 * Decoupled, high-performance AI orchestrator for Next.js and VPS.
 * Provides Anti-Token-Leak protection with in-memory LRU+TTL caching and rate limits by default,
 * completely independent of any database.
 * Supports DeepSeek, OpenAI, Claude/Anthropic, and Google Gemini.
 */
class IA {
  static cache = defaultMemoryCache;

  /**
   * Resolves system prompt from custom string, function, or fallback.
   * Completely decoupled from database.
   * @param {string} userQuestion
   * @param {string|Function} [promptDef]
   * @returns {Promise<string>}
   */
  static async resolveSystemPrompt(userQuestion, promptDef = null) {
    // The user's question is sent ONLY as the user message. Embedding it in the
    // system prompt would give user input operator-level authority (prompt injection).
    if (typeof promptDef === "function") {
      return String((await promptDef(userQuestion)) ?? "");
    }
    if (typeof promptDef === "string" && promptDef.trim().length > 0) {
      return promptDef;
    }

    const year = new Date().getFullYear();
    return `Eres un asistente virtual profesional y servicial. El año actual es ${year}.\nReglas:\n1. Sé conciso, preciso y amable.\n2. Si no tienes certeza de un dato, invita al usuario a consultar con el equipo humano.`;
  }

  /**
   * Builds the cache key for a question. It covers everything that changes the answer
   * (year, provider, model, endpoint, sampling params, resolved system prompt, question),
   * so an answer generated for one prompt/tenant is never served to another.
   * @param {Object} params
   * @param {string} params.message
   * @param {string} params.systemPrompt - The RESOLVED system prompt string.
   * @param {string} [params.provider="deepseek"]
   * @param {Object} [params.options={}]
   * @returns {string}
   */
  static cacheKey({ message, systemPrompt, provider = "deepseek", options = {} }) {
    const normalizedProvider = String(provider || "deepseek").toLowerCase();
    const model = options.model || (options.models ? options.models.join(",") : defaultModel(normalizedProvider));
    const year = new Date().getFullYear();
    const tuple = [
      year,
      normalizedProvider,
      model,
      options.endpoint || "",
      String(systemPrompt ?? ""),
      String(message ?? "").trim().toLowerCase(),
    ];
    if (options.temperature !== undefined) tuple.push(`t:${options.temperature}`);
    if (options.max_tokens !== undefined) tuple.push(`m:${options.max_tokens}`);
    return createHash("sha256").update(JSON.stringify(tuple)).digest("hex");
  }

  /**
   * Alias for resolveSystemPrompt.
   * @param {string} userQuestion
   * @param {string|Function} [fallback]
   * @returns {Promise<string>}
   */
  static async getActiveSystemPrompt(userQuestion, fallback = null) {
    return this.resolveSystemPrompt(userQuestion, fallback);
  }

  /**
   * Calls DeepSeek AI API using standard native fetch (zero dependencies).
   * Returns "" when API key is missing or on failure so callers never cache fallback text.
   * @param {string} systemPrompt
   * @param {string} userMessage
   * @param {Object} [options={}]
   * @returns {Promise<string>}
   */
  static async callDeepSeek(systemPrompt, userMessage, options = {}) {
    const apiKey = cleanKey(options.apiKey || process.env.DEEPSEEK_API_KEY);
    if (!apiKey || apiKey === "default") return "";

    const endpoint = options.endpoint || "https://api.deepseek.com/chat/completions";
    const models = options.models || [options.model || defaultModel("deepseek")];

    for (const model of models) {
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({
            model,
            messages: [
              { role: "system", content: systemPrompt },
              { role: "user", content: userMessage },
            ],
            stream: false,
            temperature: options.temperature ?? 0.7,
            max_tokens: options.max_tokens ?? 1024,
          }),
          signal: timeoutSignal(options),
        });

        if (response.ok) {
          const json = await response.json();
          const content = json?.choices?.[0]?.message?.content;
          if (content) return content.trim();
        } else {
          await logHttpError("DeepSeek", model, response);
        }
      } catch (err) {
        console.warn(`[AI WARN] DeepSeek model ${model} error:`, err.message);
      }
    }

    return "";
  }

  /**
   * Calls OpenAI Chat Completions API using native fetch.
   * @param {string} systemPrompt
   * @param {string} userMessage
   * @param {Object} [options={}]
   * @returns {Promise<string>}
   */
  static async callOpenAI(systemPrompt, userMessage, options = {}) {
    const apiKey = cleanKey(options.apiKey || process.env.OPENAI_API_KEY);
    if (!apiKey) return "";

    const endpoint = options.endpoint || "https://api.openai.com/v1/chat/completions";
    const model = options.model || defaultModel("openai");

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userMessage },
          ],
          stream: false,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
          ...(options.max_tokens !== undefined ? { max_tokens: options.max_tokens } : {}),
        }),
        signal: timeoutSignal(options),
      });

      if (response.ok) {
        const json = await response.json();
        return json?.choices?.[0]?.message?.content?.trim() || "";
      }
      await logHttpError("OpenAI", model, response);
    } catch (err) {
      console.warn("[AI ERROR] OpenAI call failed:", err.message);
    }
    return "";
  }

  /**
   * Calls Anthropic / Claude Messages API.
   * @param {string} systemPrompt
   * @param {string} userMessage
   * @param {Object} [options={}]
   * @returns {Promise<string>}
   */
  static async callClaude(systemPrompt, userMessage, options = {}) {
    const apiKey = cleanKey(options.apiKey || process.env.ANTHROPIC_API_KEY);
    if (!apiKey) return "";

    const endpoint = options.endpoint || "https://api.anthropic.com/v1/messages";
    const model = options.model || defaultModel("claude");

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
        },
        body: JSON.stringify({
          model,
          max_tokens: options.max_tokens ?? 1024,
          ...(options.temperature !== undefined ? { temperature: options.temperature } : {}),
          system: systemPrompt,
          messages: [{ role: "user", content: userMessage }],
        }),
        signal: timeoutSignal(options),
      });

      if (response.ok) {
        const json = await response.json();
        if (json?.stop_reason === "refusal") {
          console.warn(`[AI WARN] Claude model ${model} declined the request (refusal).`);
          return "";
        }
        // The response can contain several blocks (e.g. thinking + text): join the text ones.
        const text = (json?.content || [])
          .filter((block) => block?.type === "text" && typeof block.text === "string")
          .map((block) => block.text)
          .join("")
          .trim();
        return text;
      }
      await logHttpError("Claude", model, response);
    } catch (err) {
      console.warn("[AI ERROR] Claude call failed:", err.message);
    }
    return "";
  }

  /**
   * Calls Google Gemini Generative Language API.
   * @param {string} systemPrompt
   * @param {string} userMessage
   * @param {Object} [options={}]
   * @returns {Promise<string>}
   */
  static async callGemini(systemPrompt, userMessage, options = {}) {
    const apiKey = cleanKey(options.apiKey || process.env.GEMINI_API_KEY);
    if (!apiKey) return "";

    const model = options.model || defaultModel("gemini");
    // The key goes in a header: in the query string it ends up in proxy/access logs.
    const endpoint =
      options.endpoint ||
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;

    const generationConfig = {};
    if (options.temperature !== undefined) generationConfig.temperature = options.temperature;
    if (options.max_tokens !== undefined) generationConfig.maxOutputTokens = options.max_tokens;

    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents: [{ role: "user", parts: [{ text: userMessage }] }],
          ...(Object.keys(generationConfig).length > 0 ? { generationConfig } : {}),
        }),
        signal: timeoutSignal(options),
      });

      if (response.ok) {
        const json = await response.json();
        const parts = json?.candidates?.[0]?.content?.parts || [];
        return parts.map((p) => p?.text || "").join("").trim();
      }
      await logHttpError("Gemini", model, response);
    } catch (err) {
      console.warn("[AI ERROR] Gemini call failed:", err.message);
    }
    return "";
  }

  /**
   * Processes AI chat with Anti-Token-Leak caching and rate limiting.
   * Completely independent of database by default.
   */
  static async processChat(params) {
    const {
      message,
      request = null,
      ip: ipParam = null,
      userAgent = "",
      provider: rawProvider = "deepseek",
      systemPrompt = null,
      cache = true,
      cacheKey: customCacheKey = null,
      cacheTtlMs = undefined,
      rateLimit = true,
      limitPerMinute = 6,
      limitPerDay = 30,
      maxMessageLength = DEFAULT_MAX_MESSAGE_LENGTH,
      onLog = null,
      options = {},
    } = typeof params === "string" ? { message: params } : params;

    const provider = String(rawProvider || "deepseek").trim().toLowerCase();
    if (!SUPPORTED_PROVIDERS.has(provider)) {
      return {
        data: { error: `Proveedor IA no soportado: '${rawProvider}'. Usa deepseek, openai, claude o gemini.` },
        statusCode: 400,
      };
    }

    // Without an explicit ip, derive it from the request (spoof-resistant), otherwise
    // every anonymous caller would share a single "127.0.0.1" quota.
    const ip = ipParam || (request ? RateLimit.getClientIp(request) : null) || "unknown";

    const startTime = Date.now();
    const normalizedMessage = String(message ?? "").trim();
    if (!normalizedMessage) {
      return { data: { error: "El mensaje no puede estar vacío." }, statusCode: 400 };
    }
    if (maxMessageLength && normalizedMessage.length > maxMessageLength) {
      return {
        data: { error: `El mensaje no puede superar los ${maxMessageLength} caracteres.` },
        statusCode: 413,
      };
    }

    // 1. Resolve System Prompt (pure in-memory or custom function)
    const sysPrompt = await this.resolveSystemPrompt(normalizedMessage, systemPrompt);

    // The cache key covers everything that changes the answer: provider, model,
    // endpoint, system prompt and question. Otherwise an answer generated for one
    // prompt/tenant/user would be served to another.
    const cacheKey =
      customCacheKey ||
      this.cacheKey({ message: normalizedMessage, systemPrompt: sysPrompt, provider, options });

    const cacheStore = typeof cache === "object" && cache !== null ? cache : (cache ? defaultMemoryCache : null);

    // 2. In-memory Anti-Token-Leak Cache Hit
    if (cacheStore) {
      const cachedResponse = await cacheStore.get(cacheKey);
      if (cachedResponse) {
        if (typeof onLog === "function") {
          try {
            await onLog({
              question: normalizedMessage,
              response: cachedResponse,
              ip,
              userAgent,
              cached: true,
              durationMs: Date.now() - startTime,
            });
          } catch {}
        }
        return { data: { response: cachedResponse, cached: true }, statusCode: 200 };
      }
    }

    // 3. In-memory Rate Limiting
    if (rateLimit) {
      const rateCheck = RateLimit.checkAI({
        key: ip,
        limitPerMinute,
        limitPerDay,
      });

      if (rateCheck.exceeded) {
        if (typeof onLog === "function") {
          try {
            await onLog({
              question: normalizedMessage,
              response: `[BLOQUEADO] ${rateCheck.message}`,
              ip,
              userAgent,
              cached: false,
              blocked: true,
              durationMs: Date.now() - startTime,
            });
          } catch {}
        }
        return {
          data: { error: rateCheck.message, retryAfter: rateCheck.retryAfter },
          statusCode: 429,
        };
      }
    }

    // 4. Call Remote Provider
    let aiResponse = "";
    if (provider === "openai") {
      aiResponse = await this.callOpenAI(sysPrompt, normalizedMessage, options);
    } else if (provider === "claude" || provider === "anthropic") {
      aiResponse = await this.callClaude(sysPrompt, normalizedMessage, options);
    } else if (provider === "gemini") {
      aiResponse = await this.callGemini(sysPrompt, normalizedMessage, options);
    } else {
      aiResponse = await this.callDeepSeek(sysPrompt, normalizedMessage, options);
    }

    // 5. Store Cache and Invoke onLog hook
    if (aiResponse) {
      if (cacheStore) {
        await cacheStore.set(cacheKey, aiResponse, cacheTtlMs);
      }
      if (typeof onLog === "function") {
        try {
          await onLog({
            question: normalizedMessage,
            response: aiResponse,
            ip,
            userAgent,
            cached: false,
            durationMs: Date.now() - startTime,
          });
        } catch {}
      }
      return { data: { response: aiResponse, cached: false }, statusCode: 200 };
    }

    const defaultResp =
      options.defaultResponse ||
      "No pudimos procesar tu respuesta en este momento. Por favor contáctanos directamente para atención personalizada.";

    if (typeof onLog === "function") {
      try {
        await onLog({
          question: normalizedMessage,
          response: defaultResp,
          ip,
          userAgent,
          cached: false,
          fallback: true,
          durationMs: Date.now() - startTime,
        });
      } catch {}
    }

    return { data: { response: defaultResp, cached: false, fallback: true }, statusCode: 200 };
  }

  /**
   * Alias for processChat.
   */
  static async chat(params) {
    return this.processChat(params);
  }
}

export { IA, MemoryCache };
export default IA;
