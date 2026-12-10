import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import Mailer from "./mailer.js";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const emailOtpState = (globalThis.__seip_next_email_otp ??= {
  codes: new Map(),
  timer: null,
});

if (!emailOtpState.timer) {
  emailOtpState.timer = setInterval(() => {
    const now = Date.now();
    for (const [k, entry] of emailOtpState.codes) {
      if (entry.expiresAt <= now) emailOtpState.codes.delete(k);
    }
  }, 60000);
  emailOtpState.timer.unref?.();
}

function base32Encode(buf) {
  const bytes = Buffer.isBuffer(buf) ? buf : Buffer.from(buf);
  let bits = 0;
  let value = 0;
  let output = "";
  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32Decode(str) {
  const clean = String(str ?? "")
    .toUpperCase()
    .replace(/[\s=-]+/g, "");
  if (!clean) {
    throw new Error("[OTP ERROR] Secret cannot be empty.");
  }
  let bits = 0;
  let value = 0;
  const out = [];
  for (let i = 0; i < clean.length; i += 1) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) {
      throw new Error(`[OTP ERROR] Invalid Base32 character '${clean[i]}' in secret.`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotpAtCounter(keyBuffer, counter, digits = 6, algorithm = "sha1") {
  const alg = String(algorithm || "sha1").toLowerCase();
  if (!["sha1", "sha256", "sha512"].includes(alg)) {
    throw new Error(`[OTP ERROR] Unsupported TOTP algorithm '${algorithm}'. Use sha1, sha256 or sha512.`);
  }
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac(alg, keyBuffer).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binCode =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const mod = 10 ** digits;
  return String(binCode % mod).padStart(digits, "0");
}

function safeEqualText(a, b) {
  const bufA = Buffer.from(String(a), "utf8");
  const bufB = Buffer.from(String(b), "utf8");
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

// ============================================================================
// Pure-JS ISO/IEC 18004 QR Code Encoder (Byte mode, ECC Level M, Versions 1..10)
// ============================================================================

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(ecLen) {
  let poly = [1];
  for (let i = 0; i < ecLen; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Uint8Array(data.length + ecLen);
  res.set(data);
  for (let i = 0; i < data.length; i += 1) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Version 1..10 specs for ECC Level M:
// dataCw: total data codewords, ecPerBlock: EC codewords per block,
// blocks: [[count, dataCwPerBlock], ...], align: alignment pattern coords
const QR_M_VERSIONS = [
  null,
  { version: 1, dataCw: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
  { version: 2, dataCw: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
  { version: 3, dataCw: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
  { version: 4, dataCw: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
  { version: 5, dataCw: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
  { version: 6, dataCw: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
  { version: 7, dataCw: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { version: 8, dataCw: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { version: 9, dataCw: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { version: 10, dataCw: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] },
];

function selectQrVersion(byteLen) {
  for (let v = 1; v < QR_M_VERSIONS.length; v += 1) {
    const spec = QR_M_VERSIONS[v];
    const countBits = v >= 10 ? 16 : 8;
    const totalBits = 4 + countBits + byteLen * 8;
    if (totalBits <= spec.dataCw * 8) return spec;
  }
  throw new Error(`[OTP ERROR] QR payload too long (${byteLen} bytes, max 213 bytes).`);
}

function encodeQrCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >>> i) & 1);
    }
  };

  // Mode: Byte (0100)
  pushBits(0b0100, 4);
  // Character count
  pushBits(bytes.length, spec.version >= 10 ? 16 : 8);
  // Payload bytes
  for (let i = 0; i < bytes.length; i += 1) {
    pushBits(bytes[i], 8);
  }
  // Terminator (up to 4 zero bits)
  const capacityBits = spec.dataCw * 8;
  const termLen = Math.min(4, capacityBits - bits.length);
  pushBits(0, termLen);
  // Pad to byte boundary
  while (bits.length % 8 !== 0) bits.push(0);

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j += 1) b = (b << 1) | bits[i + j];
    dataBytes.push(b);
  }
  const padCodewords = [0xec, 0x11];
  let padIdx = 0;
  while (dataBytes.length < spec.dataCw) {
    dataBytes.push(padCodewords[padIdx % 2]);
    padIdx += 1;
  }

  // Split into blocks & compute Reed-Solomon EC codewords
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const [count, cwPerBlock] of spec.blocks) {
    for (let i = 0; i < count; i += 1) {
      const slice = Uint8Array.from(dataBytes.slice(offset, offset + cwPerBlock));
      offset += cwPerBlock;
      dataBlocks.push(slice);
      ecBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
    }
  }

  // Interleave data codewords, then EC codewords
  const result = [];
  const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) result.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) {
      result.push(ec[i]);
    }
  }
  return result;
}

function qrFormatBits(mask) {
  // ECC Level M = 00
  const data = mask & 7;
  let rem = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x537 << (i - 10);
  }
  return ((data << 10) | rem) ^ 0x5412;
}

function qrVersionBits(version) {
  let rem = version << 12;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >>> i) & 1) rem ^= 0x1f25 << (i - 12);
  }
  return (version << 12) | rem;
}

function buildQrTemplate(spec) {
  const size = 17 + 4 * spec.version;
  const modules = Array.from({ length: size }, () => new Array(size).fill(false));
  const isFunction = Array.from({ length: size }, () => new Array(size).fill(false));

  const setFunc = (r, c, dark) => {
    if (r >= 0 && r < size && c >= 0 && c < size) {
      modules[r][c] = dark;
      isFunction[r][c] = true;
    }
  };

  const drawFinder = (top, left) => {
    for (let dy = -1; dy <= 7; dy += 1) {
      for (let dx = -1; dx <= 7; dx += 1) {
        const r = top + dy;
        const c = left + dx;
        if (r < 0 || r >= size || c < 0 || c >= size) continue;
        const dist = Math.max(Math.abs(dy - 3), Math.abs(dx - 3));
        const dark = dist !== 2 && dist !== 4;
        setFunc(r, c, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    setFunc(6, i, i % 2 === 0);
    setFunc(i, 6, i % 2 === 0);
  }

  // Dark module
  setFunc(4 * spec.version + 9, 8, true);

  // Alignment patterns
  const coords = spec.align;
  for (const rCenter of coords) {
    for (const cCenter of coords) {
      const overlapsTopLeft = rCenter <= 8 && cCenter <= 8;
      const overlapsTopRight = rCenter <= 8 && cCenter >= size - 9;
      const overlapsBottomLeft = rCenter >= size - 9 && cCenter <= 8;
      if (overlapsTopLeft || overlapsTopRight || overlapsBottomLeft) continue;
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const dist = Math.max(Math.abs(dy), Math.abs(dx));
          setFunc(rCenter + dy, cCenter + dx, dist !== 1);
        }
      }
    }
  }

  // Reserve format info areas
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }

  // Version info (versions >= 7)
  if (spec.version >= 7) {
    const vBits = qrVersionBits(spec.version);
    for (let i = 0; i < 18; i += 1) {
      const dark = ((vBits >>> i) & 1) === 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      setFunc(a, b, dark);
      setFunc(b, a, dark);
    }
  }

  return { size, modules, isFunction };
}

function drawFormatInfo(modules, size, mask) {
  const bits = qrFormatBits(mask);
  // Copy 1: around top-left finder
  const horizCols = [8, 7, 5, 4, 3, 2, 1, 0];
  for (let i = 0; i < 8; i += 1) {
    modules[8][horizCols[i]] = ((bits >>> (7 + i)) & 1) === 1;
  }
  const vertRows = [0, 1, 2, 3, 4, 5, 7];
  for (let i = 0; i < 7; i += 1) {
    modules[vertRows[i]][8] = ((bits >>> i) & 1) === 1;
  }
  // Copy 2: bottom-left (bits 14..8) & top-right (bits 7..0)
  for (let i = 0; i < 7; i += 1) {
    modules[size - 1 - i][8] = ((bits >>> (14 - i)) & 1) === 1;
  }
  for (let i = 0; i < 8; i += 1) {
    modules[8][size - 8 + i] = ((bits >>> (7 - i)) & 1) === 1;
  }
}

function maskCondition(mask, r, c) {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function qrPenalty(modules, size) {
  let score = 0;

  // Rule 1: 5+ consecutive same-color modules in row/col
  for (let r = 0; r < size; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < size; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < size; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[r][c];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r += 1) {
    for (let c = 0; c < size - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 3: 1:1:3:1:1:4 or 4:1:1:3:1:1 pattern
  const matchFinder = (arr) => {
    let count = 0;
    for (let i = 0; i <= arr.length - 11; i += 1) {
      const p1 =
        arr[i] &&
        !arr[i + 1] &&
        arr[i + 2] &&
        arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        !arr[i + 7] &&
        !arr[i + 8] &&
        !arr[i + 9] &&
        !arr[i + 10];
      const p2 =
        !arr[i] &&
        !arr[i + 1] &&
        !arr[i + 2] &&
        !arr[i + 3] &&
        arr[i + 4] &&
        !arr[i + 5] &&
        arr[i + 6] &&
        arr[i + 7] &&
        arr[i + 8] &&
        !arr[i + 9] &&
        arr[i + 10];
      if (p1 || p2) count += 40;
    }
    return count;
  };
  for (let r = 0; r < size; r += 1) {
    score += matchFinder(modules[r]);
  }
  for (let c = 0; c < size; c += 1) {
    const colArr = [];
    for (let r = 0; r < size; r += 1) colArr.push(modules[r][c]);
    score += matchFinder(colArr);
  }

  // Rule 4: dark module balance around 50%
  let darkCount = 0;
  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) darkCount += 1;
    }
  }
  const total = size * size;
  const k = Math.floor(Math.abs(darkCount * 20 - total * 10) / total);
  score += k * 10;

  return score;
}

function generateQrMatrix(text) {
  const bytes = Buffer.from(String(text ?? ""), "utf8");
  const spec = selectQrVersion(bytes.length);
  const codewords = encodeQrCodewords(bytes, spec);
  const { size, modules, isFunction } = buildQrTemplate(spec);

  // Place data + EC bits in zigzag order
  let bitIndex = 0;
  const totalDataBits = codewords.length * 8;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunction[r][c]) continue;
        let bit = false;
        if (bitIndex < totalDataBits) {
          const cw = codewords[bitIndex >>> 3];
          bit = ((cw >>> (7 - (bitIndex & 7))) & 1) === 1;
          bitIndex += 1;
        }
        modules[r][c] = bit;
      }
    }
    upward = !upward;
  }

  // Pick optimal mask (0..7)
  let bestMask = 0;
  let bestScore = Infinity;
  let bestGrid = null;

  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = modules.map((row) => row.slice());
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        if (!isFunction[r][c] && maskCondition(mask, r, c)) {
          candidate[r][c] = !candidate[r][c];
        }
      }
    }
    drawFormatInfo(candidate, size, mask);
    const score = qrPenalty(candidate, size);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestGrid = candidate;
    }
  }

  void bestMask;
  return bestGrid;
}

/**
 * Zero-dependency Two-Factor Authentication (TOTP RFC 6238, QR SVG/Terminal,
 * Recovery Codes, and Email OTP via Mailer).
 */
class Otp {
  /**
   * Generates a random Base32 TOTP secret.
   * @param {{ bytes?: number }} [options={}]
   * @returns {string}
   */
  static generateSecret(options = {}) {
    const bytes = Math.max(10, Number.parseInt(options.bytes ?? 20, 10) || 20);
    return base32Encode(randomBytes(bytes));
  }

  /**
   * Generates a TOTP code for the given Base32 secret and timestamp.
   * @param {string} secret
   * @param {{ step?: number, digits?: number, algorithm?: "sha1"|"sha256"|"sha512", timestamp?: number }} [options={}]
   * @returns {string}
   */
  static generate(secret, options = {}) {
    const {
      step = 30,
      digits = 6,
      algorithm = "sha1",
      timestamp = Date.now(),
    } = options;
    const key = base32Decode(secret);
    const counter = Math.floor(Math.floor(timestamp / 1000) / step);
    return hotpAtCounter(key, counter, digits, algorithm);
  }

  /**
   * Verifies a user-supplied TOTP token against a Base32 secret.
   * Supports clock-drift `window` and anti-replay via `lastUsedStep`.
   * @param {string} token
   * @param {string} secret
   * @param {{ window?: number, step?: number, digits?: number, algorithm?: "sha1"|"sha256"|"sha512", timestamp?: number, lastUsedStep?: number|null }} [options={}]
   * @returns {{ valid: boolean, delta?: number, step?: number, replayed?: boolean }}
   */
  static verify(token, secret, options = {}) {
    const {
      window = 1,
      step = 30,
      digits = 6,
      algorithm = "sha1",
      timestamp = Date.now(),
      lastUsedStep = null,
    } = options;

    const clean = String(token ?? "").replace(/[\s-]+/g, "");
    if (clean.length !== digits || !/^\d+$/.test(clean)) {
      return { valid: false };
    }

    let key;
    try {
      key = base32Decode(secret);
    } catch {
      return { valid: false };
    }

    const currentStep = Math.floor(Math.floor(timestamp / 1000) / step);
    const maxOffset = Math.max(0, Number.parseInt(window, 10) || 0);

    let matchedDelta = null;
    let matchedStep = null;

    for (let delta = -maxOffset; delta <= maxOffset; delta += 1) {
      const candidateStep = currentStep + delta;
      if (candidateStep < 0) continue;
      const expected = hotpAtCounter(key, candidateStep, digits, algorithm);
      if (safeEqualText(clean, expected)) {
        matchedDelta = delta;
        matchedStep = candidateStep;
      }
    }

    if (matchedStep === null) {
      return { valid: false };
    }

    if (
      lastUsedStep !== null &&
      lastUsedStep !== undefined &&
      Number.isFinite(Number(lastUsedStep)) &&
      matchedStep <= Number(lastUsedStep)
    ) {
      return { valid: false, replayed: true };
    }

    return { valid: true, delta: matchedDelta, step: matchedStep };
  }

  /**
   * Builds an `otpauth://totp/...` URI compatible with Google Authenticator / Authy.
   * @param {{ secret: string, account: string, issuer?: string, digits?: number, period?: number, algorithm?: string }} params
   * @returns {string}
   */
  static keyUri({ secret, account, issuer = "App", digits = 6, period = 30, algorithm = "sha1" }) {
    const cleanSecret = String(secret || "")
      .toUpperCase()
      .replace(/[\s=-]+/g, "");
    const acct = String(account || "user");
    const iss = String(issuer || "").trim();
    const label = iss ? `${encodeURIComponent(iss)}:${encodeURIComponent(acct)}` : encodeURIComponent(acct);

    const qs = new URLSearchParams({
      secret: cleanSecret,
      ...(iss ? { issuer: iss } : {}),
      algorithm: String(algorithm || "sha1").toUpperCase(),
      digits: String(digits),
      period: String(period),
    });
    return `otpauth://totp/${label}?${qs.toString()}`;
  }

  /**
   * Encodes a string into a QR boolean matrix (`true` = dark module).
   * @param {string} text
   * @returns {boolean[][]}
   */
  static qrMatrix(text) {
    return generateQrMatrix(text);
  }

  /**
   * Renders a QR code as a crisp self-contained SVG string.
   * @param {string} text
   * @param {{ size?: number, margin?: number, fg?: string, bg?: string }} [options={}]
   * @returns {string}
   */
  static toSvg(text, options = {}) {
    const { size = 200, margin = 2, fg = "#000000", bg = "#ffffff" } = options;
    const matrix = generateQrMatrix(text);
    const dim = matrix.length + margin * 2;
    const paths = [];
    for (let r = 0; r < matrix.length; r += 1) {
      for (let c = 0; c < matrix.length; c += 1) {
        if (matrix[r][c]) {
          paths.push(`M${c + margin},${r + margin}h1v1h-1z`);
        }
      }
    }
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${dim} ${dim}" width="${size}" height="${size}" role="img" aria-label="QR Code" shape-rendering="crispEdges">`,
      `<rect width="${dim}" height="${dim}" fill="${bg}"/>`,
      `<path d="${paths.join("")}" fill="${fg}"/>`,
      `</svg>`,
    ].join("");
  }

  /**
   * Renders a compact QR code for terminal output using Unicode half-blocks.
   * @param {string} text
   * @param {{ margin?: number }} [options={}]
   * @returns {string}
   */
  static toTerminal(text, options = {}) {
    const margin = Math.max(1, Number.parseInt(options.margin ?? 2, 10) || 2);
    const matrix = generateQrMatrix(text);
    const n = matrix.length;
    const dim = n + margin * 2;

    // Quiet zone is light modules around the dark QR modules.
    // Invert for dark terminals so white background surrounds black modules (`██` = light, `  ` = dark)
    //Wait: phone scanners handle both, but black-on-white ("█" = white module) scans universally on dark terminals!
    const isLight = (r, c) => {
      const mr = r - margin;
      const mc = c - margin;
      if (mr < 0 || mr >= n || mc < 0 || mc >= n) return true;
      return !matrix[mr][mc];
    };

    const lines = [];
    for (let r = 0; r < dim; r += 2) {
      let line = "";
      for (let c = 0; c < dim; c += 1) {
        const top = isLight(r, c);
        const bottom = r + 1 < dim ? isLight(r + 1, c) : true;
        if (top && bottom) line += "█";
        else if (top && !bottom) line += "▀";
        else if (!top && bottom) line += "▄";
        else line += " ";
      }
      lines.push(line);
    }
    return lines.join("\n");
  }

  /**
   * Generates single-use recovery codes and their salted SHA-256 hashes.
   * Store `hashes` in the database and display `codes` to the user once.
   * @param {number} [count=8]
   * @returns {{ codes: string[], hashes: string[] }}
   */
  static generateRecoveryCodes(count = 8) {
    const total = Math.max(1, Math.min(32, Number.parseInt(count, 10) || 8));
    const codes = [];
    const hashes = [];
    for (let i = 0; i < total; i += 1) {
      const rnd = randomBytes(8);
      let raw = "";
      for (let j = 0; j < 8; j += 1) {
        raw += RECOVERY_ALPHABET[rnd[j] % RECOVERY_ALPHABET.length];
      }
      const formatted = `${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
      const salt = randomBytes(16).toString("hex");
      const digest = createHmac("sha256", salt).update(raw).digest("hex");
      codes.push(formatted);
      hashes.push(`$otp-rc$${salt}$${digest}`);
    }
    return { codes, hashes };
  }

  /**
   * Verifies a recovery code against stored hashes and returns the remaining unused hashes.
   * @param {string} code
   * @param {string[]|string} storedHashes
   * @returns {{ valid: boolean, remaining: string[] }}
   */
  static verifyRecoveryCode(code, storedHashes) {
    let hashes = [];
    if (Array.isArray(storedHashes)) {
      hashes = storedHashes;
    } else if (typeof storedHashes === "string" && storedHashes.trim()) {
      try {
        const parsed = JSON.parse(storedHashes);
        if (Array.isArray(parsed)) hashes = parsed;
      } catch {
        hashes = [];
      }
    }

    const clean = String(code ?? "")
      .toUpperCase()
      .replace(/[\s-]+/g, "");
    if (!clean || hashes.length === 0) {
      return { valid: false, remaining: [...hashes] };
    }

    let matchedIdx = -1;
    for (let i = 0; i < hashes.length; i += 1) {
      const entry = String(hashes[i] || "");
      const parts = entry.split("$");
      if (parts.length !== 4 || parts[1] !== "otp-rc") continue;
      const [, , salt, expectedHex] = parts;
      const actualHex = createHmac("sha256", salt).update(clean).digest("hex");
      if (safeEqualText(actualHex, expectedHex) && matchedIdx === -1) {
        matchedIdx = i;
      }
    }

    if (matchedIdx === -1) {
      return { valid: false, remaining: [...hashes] };
    }

    const remaining = hashes.filter((_, idx) => idx !== matchedIdx);
    return { valid: true, remaining };
  }

  /**
   * Creates and stores a short-lived numeric OTP code for an identifier (e.g. email).
   * @param {{ identifier: string, ttlMs?: number, digits?: number, maxAttempts?: number }} params
   * @returns {{ code: string, expiresAt: number }}
   */
  static createEmailCode({ identifier, ttlMs = 10 * 60 * 1000, digits = 6, maxAttempts = 5 }) {
    const key = String(identifier ?? "").trim().toLowerCase();
    if (!key) {
      throw new Error("[OTP ERROR] identifier is required for Email OTP.");
    }
    const len = Math.max(4, Math.min(10, Number.parseInt(digits, 10) || 6));
    const maxVal = 10 ** len;
    const rnd = randomBytes(4).readUInt32BE(0) % maxVal;
    const code = String(rnd).padStart(len, "0");
    const salt = randomBytes(16).toString("hex");
    const digest = createHmac("sha256", salt).update(code).digest("hex");
    const expiresAt = Date.now() + Math.max(1000, ttlMs);

    emailOtpState.codes.set(key, {
      salt,
      digest,
      expiresAt,
      attempts: 0,
      maxAttempts: Math.max(1, maxAttempts),
    });

    return { code, expiresAt };
  }

  /**
   * Verifies (and consumes on success or exhaustion) a stored Email OTP code.
   * @param {string} identifier
   * @param {string} code
   * @returns {{ valid: boolean, reason?: "missing"|"expired"|"attempts_exceeded"|"mismatch" }}
   */
  static verifyEmailCode(identifier, code) {
    const key = String(identifier ?? "").trim().toLowerCase();
    const entry = emailOtpState.codes.get(key);
    if (!entry) return { valid: false, reason: "missing" };
    if (entry.expiresAt <= Date.now()) {
      emailOtpState.codes.delete(key);
      return { valid: false, reason: "expired" };
    }

    entry.attempts += 1;
    const clean = String(code ?? "").replace(/[\s-]+/g, "");
    const actualDigest = createHmac("sha256", entry.salt).update(clean).digest("hex");

    if (safeEqualText(actualDigest, entry.digest)) {
      emailOtpState.codes.delete(key);
      return { valid: true };
    }

    if (entry.attempts >= entry.maxAttempts) {
      emailOtpState.codes.delete(key);
      return { valid: false, reason: "attempts_exceeded" };
    }

    return { valid: false, reason: "mismatch" };
  }

  /**
   * Generates a one-time numeric code and sends it via `Mailer`.
   * @param {Object} params
   * @returns {Promise<{ sent: boolean, expiresAt: number, messageId: string }>}
   */
  static async sendEmailCode({
    to,
    from,
    identifier = to,
    subject,
    appName = "App",
    ttlMs = 10 * 60 * 1000,
    digits = 6,
    maxAttempts = 5,
    mailerConfig = {},
    text,
    html,
  }) {
    if (!to) {
      throw new Error("[OTP ERROR] 'to' email address is required.");
    }
    const { code, expiresAt } = this.createEmailCode({ identifier, ttlMs, digits, maxAttempts });
    const minutes = Math.max(1, Math.round(ttlMs / 60000));
    const mailSubject = subject || `${appName} - Código de verificación: ${code}`;
    const mailText =
      text ||
      `Tu código de verificación para ${appName} es: ${code}\n\nEste código expira en ${minutes} minutos.`;
    const mailHtml =
      html ||
      `<div style="font-family:system-ui,-apple-system,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:10px">` +
        `<h2 style="margin:0 0 12px;font-size:18px;color:#18181b">${appName}</h2>` +
        `<p style="margin:0 0 16px;color:#52525b;font-size:14px">Usa este código para completar tu verificación:</p>` +
        `<div style="font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 20px;background:#f4f4f5;border-radius:8px;text-align:center;color:#18181b">${code}</div>` +
        `<p style="margin:16px 0 0;color:#71717a;font-size:12px">Expira en ${minutes} minutos. Si no solicitaste este código, ignora este mensaje.</p>` +
        `</div>`;

    const res = await Mailer.send(
      {
        ...(from ? { from } : {}),
        to,
        subject: mailSubject,
        text: mailText,
        html: mailHtml,
      },
      mailerConfig
    );

    return {
      sent: true,
      expiresAt,
      messageId: res.messageId,
    };
  }

  /** Clears all in-memory Email OTP codes (mainly for tests). */
  static clearEmailCodes() {
    emailOtpState.codes.clear();
  }
}

export { Otp, base32Encode, base32Decode };
export default Otp;
