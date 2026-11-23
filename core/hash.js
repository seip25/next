import crypto from "node:crypto";
import { importOptionalDefault } from "./util/optional.js";

/** bcrypt is optional and loaded lazily through optional.js (respects registerModule). */
function loadBcrypt() {
  return importOptionalDefault("bcrypt");
}

/**
 * High-performance Password Hashing class for Next.js and Node.js.
 * Uses native node:crypto scrypt by default (zero npm dependencies, NIST recommended),
 * with seamless support for bcrypt when installed or verifying bcrypt hashes.
 */
class Hash {
  /**
   * Hashes a plain text password using scrypt (default) or bcrypt.
   * @param {string} password - The plain text password.
   * @param {Object} [options={}] - Hashing options.
   * @param {string} [options.driver="scrypt"] - Hashing driver ('scrypt' or 'bcrypt').
   * @param {number} [options.rounds=10] - Salt rounds for bcrypt (if driver is 'bcrypt').
   * @param {number} [options.N=16384] - CPU/memory cost parameter for scrypt.
   * @param {number} [options.r=8] - Block size for scrypt.
   * @param {number} [options.p=1] - Parallelization parameter for scrypt.
   * @returns {Promise<string>} Formatted password hash string.
   */
  static async make(password, options = {}) {
    if (typeof password !== "string" || !password) {
      throw new Error("[HASH ERROR] Password must be a non-empty string.");
    }

    const driver = (options.driver || "scrypt").toLowerCase();

    if (driver === "bcrypt") {
      const bcryptModule = await loadBcrypt();
      if (!bcryptModule) {
        throw new Error(
          "[HASH ERROR] 'bcrypt' package is not installed. Run 'npm install bcrypt' or use the default native scrypt driver."
        );
      }
      const rounds = options.rounds || 10;
      return bcryptModule.hash(password, rounds);
    }

    const N = options.N || 16384;
    const r = options.r || 8;
    const p = options.p || 1;
    const keylen = 64;
    const salt = crypto.randomBytes(16);

    return new Promise((resolve, reject) => {
      crypto.scrypt(
        password,
        salt,
        keylen,
        { N, r, p, maxmem: 32 * 1024 * 1024 },
        (err, derivedKey) => {
          if (err) return reject(err);
          const hashString = `$scrypt$N=${N},r=${r},p=${p}$${salt.toString("hex")}$${derivedKey.toString("hex")}`;
          resolve(hashString);
        }
      );
    });
  }

  static async hash(password, options = {}) {
    return this.make(password, options);
  }

  /**
   * Verifies a plain text password against a hash string.
   * Automatically detects scrypt or bcrypt hash formats.
   * Uses timing-safe comparison to protect against side-channel attacks.
   * @param {string} password
   * @param {string} hash
   * @returns {Promise<boolean>}
   */
  static async verify(password, hash) {
    if (
      typeof password !== "string" ||
      !password ||
      typeof hash !== "string" ||
      !hash
    ) {
      return false;
    }

    if (/^\$2[aby]\$\d{2}\$/.test(hash)) {
      const bcryptModule = await loadBcrypt();
      if (!bcryptModule) {
        console.error(
          "[HASH ERROR] A bcrypt hash was detected, but 'bcrypt' package is not installed. Run 'npm install bcrypt'."
        );
        return false;
      }
      try {
        return await bcryptModule.compare(password, hash);
      } catch {
        return false;
      }
    }

    if (hash.startsWith("$scrypt$")) {
      const parts = hash.split("$");
      if (parts.length !== 5) return false;

      const paramsStr = parts[2];
      const saltHex = parts[3];
      const originalHashHex = parts[4];

      if (!paramsStr || !saltHex || !originalHashHex) return false;

      let N = 16384,
        r = 8,
        p = 1;
      paramsStr.split(",").forEach((param) => {
        const [k, v] = param.split("=");
        if (k === "N") N = parseInt(v, 10) || N;
        if (k === "r") r = parseInt(v, 10) || r;
        if (k === "p") p = parseInt(v, 10) || p;
      });

      const salt = Buffer.from(saltHex, "hex");
      const originalHash = Buffer.from(originalHashHex, "hex");

      return new Promise((resolve) => {
        crypto.scrypt(
          password,
          salt,
          originalHash.length,
          { N, r, p, maxmem: 32 * 1024 * 1024 },
          (err, derivedKey) => {
            if (err) return resolve(false);
            try {
              const matches = crypto.timingSafeEqual(originalHash, derivedKey);
              resolve(matches);
            } catch {
              resolve(false);
            }
          }
        );
      });
    }

    return false;
  }

  static async check(password, hash) {
    return this.verify(password, hash);
  }

  /**
   * Checks if a given hash needs to be rehashed.
   * @param {string} hash
   * @param {Object} [options={}]
   * @returns {boolean}
   */
  static needsRehash(hash, options = {}) {
    if (!hash || typeof hash !== "string") return true;
    const targetDriver = (options.driver || "scrypt").toLowerCase();

    if (targetDriver === "bcrypt") {
      const match = /^\$2[aby]\$(\d{2})\$/.exec(hash);
      if (!match) return true;
      if (options.rounds !== undefined) {
        return parseInt(match[1], 10) !== Number(options.rounds);
      }
      return false;
    }

    if (!hash.startsWith("$scrypt$")) return true;

    const parts = hash.split("$");
    if (parts.length !== 5) return true;

    const paramsStr = parts[2];
    const targetN = options.N || 16384;
    const targetR = options.r || 8;
    const targetP = options.p || 1;

    return !paramsStr.includes(`N=${targetN},r=${targetR},p=${targetP}`);
  }
}

export { Hash };
export default Hash;
