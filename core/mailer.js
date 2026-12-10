import net from "node:net";
import tls from "node:tls";
import { randomBytes, randomUUID } from "node:crypto";

const CRLF = "\r\n";

function sanitizeHeader(val) {
  return String(val ?? "").replace(/[\r\n]+/g, " ").trim();
}

function encodeHeaderWord(text) {
  const clean = sanitizeHeader(text);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${Buffer.from(clean, "utf8").toString("base64")}?=`;
}

function normalizeAddresses(addr) {
  if (!addr) return [];
  const list = Array.isArray(addr) ? addr : String(addr).split(",");
  return list.map((a) => sanitizeHeader(a)).filter(Boolean);
}

function extractEmail(addr) {
  const clean = sanitizeHeader(addr);
  const match = /<([^<>@\s]+@[^<>@\s]+)>/.exec(clean);
  if (match) return match[1];
  return clean;
}

function chunkBase64(buf) {
  const b64 = Buffer.from(buf).toString("base64");
  return b64.replace(/.{1,76}/g, "$&\r\n").trimEnd();
}

function dotStuff(data) {
  // RFC 5321 §4.5.2: lines starting with "." must be prefixed with an extra "."
  return data.replace(/\r?\n/g, CRLF).replace(/(^|\r\n)\./g, "$1..");
}

/**
 * Builds an RFC 5322 / MIME 1.0 raw message string from options.
 * @param {Object} msg
 * @returns {{ raw: string, messageId: string, envelopeFrom: string, envelopeTo: string[] }}
 */
function buildMimeMessage(msg) {
  const from = sanitizeHeader(msg.from || process.env.SMTP_FROM || process.env.SMTP_USER || "");
  if (!from) {
    throw new Error("[MAILER ERROR] Missing 'from' address (pass msg.from or set SMTP_FROM).");
  }

  const toList = normalizeAddresses(msg.to);
  const ccList = normalizeAddresses(msg.cc);
  const bccList = normalizeAddresses(msg.bcc);
  const envelopeTo = [...new Set([...toList, ...ccList, ...bccList].map(extractEmail).filter(Boolean))];
  if (envelopeTo.length === 0) {
    throw new Error("[MAILER ERROR] At least one recipient ('to', 'cc', or 'bcc') is required.");
  }

  const envelopeFrom = extractEmail(from);
  const domain = envelopeFrom.split("@")[1] || "localhost";
  const messageId = `<${randomUUID()}@${domain}>`;
  const subject = encodeHeaderWord(msg.subject || "");

  const headers = [
    `From: ${from}`,
    ...(toList.length > 0 ? [`To: ${toList.join(", ")}`] : []),
    ...(ccList.length > 0 ? [`Cc: ${ccList.join(", ")}`] : []),
    ...(msg.replyTo ? [`Reply-To: ${sanitizeHeader(msg.replyTo)}`] : []),
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: ${messageId}`,
    `MIME-Version: 1.0`,
  ];

  if (msg.headers && typeof msg.headers === "object") {
    for (const [k, v] of Object.entries(msg.headers)) {
      const cleanKey = sanitizeHeader(k).replace(/:/g, "");
      if (cleanKey) headers.push(`${cleanKey}: ${sanitizeHeader(v)}`);
    }
  }

  const hasText = msg.text !== undefined && msg.text !== null && String(msg.text).length > 0;
  const hasHtml = msg.html !== undefined && msg.html !== null && String(msg.html).length > 0;
  const attachments = Array.isArray(msg.attachments) ? msg.attachments : [];

  const textPart = hasText
    ? [
        `Content-Type: text/plain; charset="utf-8"`,
        `Content-Transfer-Encoding: base64`,
        "",
        chunkBase64(Buffer.from(String(msg.text), "utf8")),
      ].join(CRLF)
    : null;

  const htmlPart = hasHtml
    ? [
        `Content-Type: text/html; charset="utf-8"`,
        `Content-Transfer-Encoding: base64`,
        "",
        chunkBase64(Buffer.from(String(msg.html), "utf8")),
      ].join(CRLF)
    : null;

  let bodySection = "";
  let bodyContentType = `text/plain; charset="utf-8"`;
  let bodyTransferEncoding = "base64";

  if (hasText && hasHtml) {
    const altBoundary = `seip_alt_${randomBytes(12).toString("hex")}`;
    bodyContentType = `multipart/alternative; boundary="${altBoundary}"`;
    bodyTransferEncoding = null;
    bodySection = [
      `--${altBoundary}`,
      textPart,
      `--${altBoundary}`,
      htmlPart,
      `--${altBoundary}--`,
    ].join(CRLF);
  } else if (hasHtml) {
    bodyContentType = `text/html; charset="utf-8"`;
    bodySection = chunkBase64(Buffer.from(String(msg.html), "utf8"));
  } else {
    bodyContentType = `text/plain; charset="utf-8"`;
    bodySection = chunkBase64(Buffer.from(String(msg.text ?? ""), "utf8"));
  }

  if (attachments.length > 0) {
    const mixBoundary = `seip_mix_${randomBytes(12).toString("hex")}`;
    headers.push(`Content-Type: multipart/mixed; boundary="${mixBoundary}"`);

    const parts = [];
    const mainHeaders = [`Content-Type: ${bodyContentType}`];
    if (bodyTransferEncoding) mainHeaders.push(`Content-Transfer-Encoding: ${bodyTransferEncoding}`);
    parts.push(`${mainHeaders.join(CRLF)}${CRLF}${CRLF}${bodySection}`);

    for (const att of attachments) {
      const filename = sanitizeHeader(att.filename || "attachment.bin").replace(/"/g, "");
      const contentType = sanitizeHeader(att.contentType || "application/octet-stream");
      const buf = Buffer.isBuffer(att.content)
        ? att.content
        : Buffer.from(String(att.content ?? ""), att.encoding || "utf8");
      parts.push(
        [
          `Content-Type: ${contentType}; name="${filename}"`,
          `Content-Disposition: attachment; filename="${filename}"`,
          `Content-Transfer-Encoding: base64`,
          "",
          chunkBase64(buf),
        ].join(CRLF)
      );
    }

    const raw =
      headers.join(CRLF) +
      CRLF +
      CRLF +
      parts.map((p) => `--${mixBoundary}${CRLF}${p}`).join(CRLF) +
      `${CRLF}--${mixBoundary}--${CRLF}`;

    return { raw, messageId, envelopeFrom, envelopeTo };
  }

  headers.push(`Content-Type: ${bodyContentType}`);
  if (bodyTransferEncoding) headers.push(`Content-Transfer-Encoding: ${bodyTransferEncoding}`);

  const raw = `${headers.join(CRLF)}${CRLF}${CRLF}${bodySection}${CRLF}`;
  return { raw, messageId, envelopeFrom, envelopeTo };
}

/**
 * Minimal line-buffered SMTP protocol session over a Node socket (`net.Socket` or `tls.TLSSocket`).
 */
class SmtpSession {
  constructor(socket, timeoutMs = 15000) {
    this.socket = socket;
    this.timeoutMs = timeoutMs;
    this.buffer = "";
    this.queue = [];
    this.closed = false;
    this._bindSocket(socket);
  }

  _bindSocket(socket) {
    this.socket = socket;
    socket.setTimeout(this.timeoutMs);

    this._onData = (chunk) => {
      this.buffer += chunk.toString("utf8");
      this._drain();
    };
    this._onError = (err) => this._failPending(err);
    this._onTimeout = () => this._failPending(new Error(`[MAILER ERROR] SMTP timeout after ${this.timeoutMs}ms.`));
    this._onClose = () => {
      this.closed = true;
      this._failPending(new Error("[MAILER ERROR] SMTP connection closed unexpectedly."));
    };

    socket.on("data", this._onData);
    socket.on("error", this._onError);
    socket.on("timeout", this._onTimeout);
    socket.on("close", this._onClose);
  }

  _unbindSocket() {
    if (!this.socket) return;
    this.socket.off("data", this._onData);
    this.socket.off("error", this._onError);
    this.socket.off("timeout", this._onTimeout);
    this.socket.off("close", this._onClose);
  }

  _failPending(err) {
    while (this.queue.length > 0) {
      const { reject } = this.queue.shift();
      reject(err);
    }
  }

  _drain() {
    while (this.queue.length > 0) {
      const lines = this.buffer.split(/\r?\n/);
      // Keep the incomplete trailing line in the buffer.
      const completeCount = lines.length - 1;
      if (completeCount <= 0) return;

      const collected = [];
      let finishedIdx = -1;
      let code = 0;

      for (let i = 0; i < completeCount; i++) {
        const line = lines[i];
        collected.push(line);
        const match = /^(\d{3})([ -])(.*)$/.exec(line);
        if (match) {
          code = Number.parseInt(match[1], 10);
          if (match[2] === " ") {
            finishedIdx = i;
            break;
          }
        }
      }

      if (finishedIdx === -1) return;

      this.buffer = lines.slice(finishedIdx + 1).join("\n");
      const { resolve } = this.queue.shift();
      resolve({ code, lines: collected, message: collected.join("\n") });
    }
  }

  readResponse() {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new Error("[MAILER ERROR] SMTP socket is closed."));
      this.queue.push({ resolve, reject });
      this._drain();
    });
  }

  async command(cmd, expectedCodes = [250]) {
    const allowed = Array.isArray(expectedCodes) ? expectedCodes : [expectedCodes];
    this.socket.write(`${cmd}${CRLF}`);
    const res = await this.readResponse();
    if (!allowed.includes(res.code)) {
      throw new Error(`[MAILER ERROR] SMTP command failed (${res.code}): ${res.message}`);
    }
    return res;
  }

  async upgradeTls(host, rejectUnauthorized = true) {
    const plainSocket = this.socket;
    this._unbindSocket();
    const tlsSocket = await new Promise((resolve, reject) => {
      const upgraded = tls.connect(
        {
          socket: plainSocket,
          servername: host,
          rejectUnauthorized,
        },
        () => resolve(upgraded)
      );
      upgraded.once("error", reject);
    });
    this._bindSocket(tlsSocket);
  }

  close() {
    this.closed = true;
    try {
      this._unbindSocket();
      this.socket?.end();
      this.socket?.destroy();
    } catch {}
  }
}

const mailerState = (globalThis.__seip_next_mailer ??= {
  outbox: [],
});

/**
 * Zero-dependency lightweight Mailer for Next.js and VPS deployments.
 * Supports native SMTP (plain, STARTTLS, implicit TLS over `node:net`/`node:tls`),
 * Resend HTTP API (`fetch`), plus `"memory"` and `"console"` transports for testing & local dev.
 */
class Mailer {
  static outbox = mailerState.outbox;

  /**
   * @param {Object} [config={}]
   * @param {"smtp"|"resend"|"memory"|"console"} [config.transport]
   * @param {string} [config.host] - SMTP host (default: process.env.SMTP_HOST)
   * @param {number} [config.port] - SMTP port (default: process.env.SMTP_PORT || 587)
   * @param {boolean} [config.secure] - Implicit TLS (true for port 465)
   * @param {boolean} [config.starttls=true] - Upgrade plain connections with STARTTLS when supported
   * @param {boolean} [config.rejectUnauthorized=true] - Verify TLS certificates
   * @param {string} [config.user] - SMTP username (default: process.env.SMTP_USER)
   * @param {string} [config.pass] - SMTP password (default: process.env.SMTP_PASS)
   * @param {string} [config.from] - Default From address (default: process.env.SMTP_FROM)
   * @param {string} [config.apiKey] - Resend API key (default: process.env.RESEND_API_KEY)
   * @param {number} [config.timeoutMs=15000]
   */
  constructor(config = {}) {
    const envTransport = String(process.env.MAIL_TRANSPORT || "").trim().toLowerCase();
    const host = config.host ?? process.env.SMTP_HOST ?? "";
    const apiKey = config.apiKey ?? process.env.RESEND_API_KEY ?? "";
    const port = Number(config.port ?? process.env.SMTP_PORT ?? (config.secure ? 465 : 587));
    const secure =
      config.secure !== undefined
        ? Boolean(config.secure)
        : process.env.SMTP_SECURE !== undefined
          ? process.env.SMTP_SECURE === "true" || process.env.SMTP_SECURE === "1"
          : port === 465;

    let transport = config.transport || envTransport;
    if (!transport) {
      if (host) transport = "smtp";
      else if (apiKey) transport = "resend";
      else transport = process.env.NODE_ENV === "test" ? "memory" : "console";
    }

    this.config = {
      transport: String(transport).toLowerCase(),
      host,
      port,
      secure,
      starttls: config.starttls ?? true,
      rejectUnauthorized: config.rejectUnauthorized ?? true,
      user: config.user ?? process.env.SMTP_USER ?? "",
      pass: config.pass ?? process.env.SMTP_PASS ?? "",
      from: config.from ?? process.env.SMTP_FROM ?? config.user ?? process.env.SMTP_USER ?? "",
      apiKey,
      heloHost: config.heloHost || "localhost",
      timeoutMs: Number(config.timeoutMs ?? 15000),
    };
    this.outbox = [];
  }

  static clearOutbox() {
    mailerState.outbox.length = 0;
  }

  async _openSmtpSession() {
    const { host, port, secure, starttls, rejectUnauthorized, user, pass, heloHost, timeoutMs } = this.config;
    if (!host) {
      throw new Error("[MAILER ERROR] SMTP host is not configured (set SMTP_HOST or pass { host }).");
    }

    const socket = await new Promise((resolve, reject) => {
      const s = secure
        ? tls.connect({ host, port, servername: host, rejectUnauthorized }, () => resolve(s))
        : net.connect({ host, port }, () => resolve(s));
      s.once("error", reject);
      s.setTimeout(timeoutMs, () => {
        s.destroy(new Error(`[MAILER ERROR] SMTP connection timeout (${host}:${port}).`));
      });
    });

    const session = new SmtpSession(socket, timeoutMs);
    try {
      const greeting = await session.readResponse();
      if (greeting.code !== 220) {
        throw new Error(`[MAILER ERROR] Unexpected SMTP greeting (${greeting.code}): ${greeting.message}`);
      }

      let ehlo = await session.command(`EHLO ${sanitizeHeader(heloHost)}`, 250);
      let capabilities = ehlo.lines.map((l) => l.toUpperCase());

      if (!secure && starttls && capabilities.some((l) => l.includes("STARTTLS"))) {
        await session.command("STARTTLS", 220);
        await session.upgradeTls(host, rejectUnauthorized);
        ehlo = await session.command(`EHLO ${sanitizeHeader(heloHost)}`, 250);
        capabilities = ehlo.lines.map((l) => l.toUpperCase());
      }

      if (user || pass) {
        const supportsPlain = capabilities.some((l) => l.includes("AUTH") && l.includes("PLAIN"));
        const supportsLogin = capabilities.some((l) => l.includes("AUTH") && l.includes("LOGIN"));
        if (supportsPlain || !supportsLogin) {
          const authToken = Buffer.from(`\u0000${user}\u0000${pass}`, "utf8").toString("base64");
          await session.command(`AUTH PLAIN ${authToken}`, 235);
        } else {
          await session.command("AUTH LOGIN", 334);
          await session.command(Buffer.from(String(user), "utf8").toString("base64"), 334);
          await session.command(Buffer.from(String(pass), "utf8").toString("base64"), 235);
        }
      }

      return session;
    } catch (err) {
      session.close();
      throw err;
    }
  }

  /**
   * Verifies connectivity & authentication with the configured SMTP server.
   * Always returns `true` for memory/console transports.
   * @returns {Promise<boolean>}
   */
  async verify() {
    if (this.config.transport === "memory" || this.config.transport === "console") {
      return true;
    }
    if (this.config.transport === "resend") {
      if (!this.config.apiKey) throw new Error("[MAILER ERROR] RESEND_API_KEY is not configured.");
      return true;
    }
    const session = await this._openSmtpSession();
    try {
      await session.command("NOOP", 250);
      try {
        await session.command("QUIT", 221);
      } catch {}
      return true;
    } finally {
      session.close();
    }
  }

  /**
   * Sends an email message using the configured transport.
   * @param {Object} msg
   * @returns {Promise<{messageId: string, accepted: string[], transport: string, raw?: string}>}
   */
  async send(msg = {}) {
    const resolvedFrom =
      msg.from ||
      this.config.from ||
      process.env.SMTP_FROM ||
      process.env.SMTP_USER ||
      (this.config.transport === "console" || this.config.transport === "memory" ? "noreply@localhost" : "");
    const fullMsg = { ...msg, from: resolvedFrom };
    const { raw, messageId, envelopeFrom, envelopeTo } = buildMimeMessage(fullMsg);

    if (this.config.transport === "memory") {
      const record = {
        messageId,
        from: fullMsg.from,
        to: normalizeAddresses(fullMsg.to),
        cc: normalizeAddresses(fullMsg.cc),
        bcc: normalizeAddresses(fullMsg.bcc),
        subject: fullMsg.subject || "",
        text: fullMsg.text ?? null,
        html: fullMsg.html ?? null,
        attachments: fullMsg.attachments || [],
        raw,
        sentAt: new Date(),
      };
      this.outbox.push(record);
      mailerState.outbox.push(record);
      return { messageId, accepted: envelopeTo, transport: "memory" };
    }

    if (this.config.transport === "console") {
      const bodyPreview =
        fullMsg.text ||
        (fullMsg.html ? String(fullMsg.html).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim() : "");
      console.log(
        [
          "────────────────── [SEIP MAILER DEV] ──────────────────",
          `From:    ${fullMsg.from}`,
          `To:      ${envelopeTo.join(", ")}`,
          `Subject: ${fullMsg.subject || "(no subject)"}`,
          `ID:      ${messageId}`,
          ...(bodyPreview ? ["Body:", bodyPreview] : []),
          "───────────────────────────────────────────────────────",
        ].join("\n")
      );
      return { messageId, accepted: envelopeTo, transport: "console" };
    }

    if (this.config.transport === "resend") {
      if (!this.config.apiKey) {
        throw new Error("[MAILER ERROR] RESEND_API_KEY is not configured.");
      }
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.config.apiKey}`,
        },
        body: JSON.stringify({
          from: fullMsg.from,
          to: normalizeAddresses(fullMsg.to),
          ...(fullMsg.cc ? { cc: normalizeAddresses(fullMsg.cc) } : {}),
          ...(fullMsg.bcc ? { bcc: normalizeAddresses(fullMsg.bcc) } : {}),
          ...(fullMsg.replyTo ? { reply_to: sanitizeHeader(fullMsg.replyTo) } : {}),
          subject: fullMsg.subject || "",
          ...(fullMsg.html ? { html: fullMsg.html } : {}),
          ...(fullMsg.text ? { text: fullMsg.text } : {}),
          ...(Array.isArray(fullMsg.attachments) && fullMsg.attachments.length > 0
            ? {
                attachments: fullMsg.attachments.map((a) => ({
                  filename: a.filename || "attachment.bin",
                  content: Buffer.isBuffer(a.content)
                    ? a.content.toString("base64")
                    : Buffer.from(String(a.content ?? ""), a.encoding || "utf8").toString("base64"),
                })),
              }
            : {}),
        }),
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new Error(`[MAILER ERROR] Resend API failed (${res.status}): ${body.slice(0, 300)}`);
      }
      const json = await res.json().catch(() => ({}));
      return { messageId: json?.id || messageId, accepted: envelopeTo, transport: "resend" };
    }

    // Native SMTP transport
    const session = await this._openSmtpSession();
    try {
      await session.command(`MAIL FROM:<${envelopeFrom}>`, 250);
      for (const rcpt of envelopeTo) {
        await session.command(`RCPT TO:<${rcpt}>`, [250, 251]);
      }
      await session.command("DATA", 354);
      const stuffed = dotStuff(raw);
      session.socket.write(`${stuffed}${stuffed.endsWith(CRLF) ? "" : CRLF}.${CRLF}`);
      const dataRes = await session.readResponse();
      if (dataRes.code !== 250) {
        throw new Error(`[MAILER ERROR] SMTP DATA rejected (${dataRes.code}): ${dataRes.message}`);
      }
      try {
        await session.command("QUIT", 221);
      } catch {}
      return { messageId, accepted: envelopeTo, transport: "smtp" };
    } finally {
      session.close();
    }
  }

  static async send(msg, config = {}) {
    return new Mailer(config).send(msg);
  }

  static async verify(config = {}) {
    return new Mailer(config).verify();
  }
}

export { Mailer, buildMimeMessage };
export default Mailer;
