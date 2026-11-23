import path from "node:path";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";
import Config from "./config.js";
import { importOptionalDefault, onModuleRegistered } from "./util/optional.js";

let multer = null;

// Populate eagerly in background without top-level await, and update immediately
// when tests or Next.js register multer via registerModule("multer", mod).
onModuleRegistered("multer", (mod) => {
  multer = mod?.default || mod || null;
});
importOptionalDefault("multer").then((mod) => {
  if (mod && !multer) multer = mod;
});

/** Canonical, safe extension per MIME type. Prevents storing uploads under executable extensions. */
const MIME_EXTENSIONS = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/jpg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "image/avif": ".avif",
  "image/bmp": ".bmp",
  "image/tiff": ".tiff",
  "application/pdf": ".pdf",
  "application/json": ".json",
  "application/zip": ".zip",
  "application/gzip": ".gz",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
  "application/vnd.ms-excel": ".xls",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/vnd.ms-powerpoint": ".ppt",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": ".pptx",
  "text/plain": ".txt",
  "text/csv": ".csv",
  "audio/mpeg": ".mp3",
  "audio/wav": ".wav",
  "audio/ogg": ".ogg",
  "video/mp4": ".mp4",
  "video/webm": ".webm",
  "video/quicktime": ".mov",
};

/** Reverse map used when serving files. */
const EXTENSION_MIME = Object.fromEntries(
  Object.entries(MIME_EXTENSIONS)
    .filter(([mime]) => mime !== "image/jpg")
    .map(([mime, ext]) => [ext, mime])
);

/** Types safe to render inline; everything else is served as a download. */
const INLINE_TYPES = new Set([
  "image/png", "image/jpeg", "image/gif", "image/webp", "image/avif", "image/bmp",
  "application/pdf", "audio/mpeg", "audio/wav", "audio/ogg", "video/mp4", "video/webm", "video/quicktime",
]);

/** Extensions that must never be written into a public/static directory. */
const BLOCKED_EXTENSIONS = new Set([
  ".html", ".htm", ".xhtml", ".shtml", ".svg", ".svgz", ".xml", ".xsl", ".xslt",
  ".js", ".mjs", ".cjs", ".jsx", ".ts", ".tsx",
  ".php", ".phtml", ".php3", ".php4", ".php5", ".phar",
  ".exe", ".dll", ".bat", ".cmd", ".com", ".msi", ".scr", ".ps1", ".psm1", ".vbs", ".wsf", ".hta",
  ".sh", ".bash", ".zsh", ".py", ".rb", ".pl", ".cgi",
  ".jar", ".war", ".wasm", ".swf",
  ".htaccess", ".htpasswd",
]);

function sanitizeExtension(ext) {
  const clean = String(ext || "").trim().toLowerCase();
  return /^\.[a-z0-9]{1,10}$/.test(clean) ? clean : "";
}

/**
 * Validates a folder option and returns it normalized with forward slashes.
 * Rejects traversal segments, absolute paths and separators.
 * @param {string} [folder="uploads"]
 * @returns {string}
 */
function safeFolder(folder = "uploads") {
  const raw = String(folder ?? "uploads").trim();
  if (!raw) return "uploads";
  // Reject absolute paths and drive-letter prefixes outright.
  if (/^[\\/]/.test(raw) || /^[a-zA-Z]:/.test(raw)) {
    throw new Error(`[UPLOAD ERROR] Invalid upload folder '${folder}'. Absolute paths are not allowed.`);
  }
  const segments = raw.split(/[\\/]+/).filter((segment) => segment.length > 0);
  if (segments.length === 0) return "uploads";
  for (const segment of segments) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(segment)) {
      throw new Error(
        `[UPLOAD ERROR] Invalid upload folder '${folder}'. Only alphanumeric, '_' and '-' segments are allowed.`
      );
    }
  }
  return segments.join("/");
}

function resolveSafeDestination(baseDir, relativeDir) {
  const base = path.resolve(baseDir);
  const dest = path.resolve(base, relativeDir);
  const rel = path.relative(base, dest);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error("[UPLOAD ERROR] Destination escapes the upload base directory.");
  }
  return dest;
}

function resolveBaseDir(folder) {
  const safe = safeFolder(folder);
  const isDesktop = Config.isDesktop();
  const root = isDesktop ? Config.userDataDir() : path.resolve(Config.appDir(), "public");
  const relativeDir = isDesktop
    ? (safe === "uploads" || safe.startsWith("uploads/") ? safe : `uploads/${safe}`)
    : safe;
  return { safe, baseDir: resolveSafeDestination(root, relativeDir) };
}

/**
 * File upload helper supporting native Next.js Server Actions / FormData,
 * Desktop persistent userData directory, Range/ETag serving, and optional multer fallback.
 */
class Upload {
  static _ensureMulter() {
    if (!multer) {
      console.error(
        "[UPLOAD ERROR] install multer via npm or bun ('npm install multer' or 'bun add multer')"
      );
      throw new Error(
        "[UPLOAD ERROR] 'multer' package is not installed. Install it with: npm install multer"
      );
    }
  }

  /**
   * Detects common binary MIME types from magic bytes (PNG, JPEG, GIF, WEBP, PDF, ZIP, GZIP).
   * Returns null when the signature is unrecognized (e.g. plain text/CSV/unknown).
   * @param {Buffer|Uint8Array} buffer
   * @returns {string|null}
   */
  static detectMime(buffer) {
    if (!buffer || buffer.length < 4) return null;
    const b = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) {
      return "image/png";
    }
    // JPEG: FF D8 FF
    if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) {
      return "image/jpeg";
    }
    // GIF: GIF87a / GIF89a
    if (b.length >= 6 && b.subarray(0, 4).toString("ascii") === "GIF8") {
      return "image/gif";
    }
    // WEBP: RIFF....WEBP
    if (
      b.length >= 12 &&
      b.subarray(0, 4).toString("ascii") === "RIFF" &&
      b.subarray(8, 12).toString("ascii") === "WEBP"
    ) {
      return "image/webp";
    }
    // PDF: %PDF
    if (b.subarray(0, 4).toString("ascii") === "%PDF") {
      return "application/pdf";
    }
    // ZIP / DOCX / XLSX / PPTX: PK\x03\x04
    if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 0x03 || b[2] === 0x05 || b[2] === 0x07)) {
      return "application/zip";
    }
    // GZIP: 1F 8B
    if (b[0] === 0x1f && b[1] === 0x8b) {
      return "application/gzip";
    }
    return null;
  }

  /**
   * Resolves target destination directory.
   * In desktop mode, redirects to Config.userDataDir() to avoid EROFS inside .asar.
   * In web/VPS mode, saves to public/<folder>.
   * @param {string} [folder="uploads"]
   * @returns {string}
   */
  static getDestination(folder = "uploads") {
    const { baseDir: dest } = resolveBaseDir(folder);
    if (!fs.existsSync(dest)) {
      fs.mkdirSync(dest, { recursive: true });
    }
    return dest;
  }

  /**
   * Saves a File/Blob uploaded via Next.js FormData in Server Actions or Route Handlers.
   * Zero-dependency native stream saving.
   * @param {File|Blob} file
   * @param {Object} [options={}]
   * @param {string} [options.folder="uploads"]
   * @param {number} [options.maxSize=10485760] - 10MB
   * @param {string[]} [options.allowedTypes=[]]
   * @param {boolean} [options.verifyMagicBytes=false] - Verify file header matches declared binary MIME type
   * @param {boolean} [options.allowDangerousExtensions=false]
   * @returns {Promise<{filename: string, url: string, path: string, size: number, mimeType: string}>}
   */
  static async save(file, options = {}) {
    if (!file || typeof file.arrayBuffer !== "function") {
      throw new Error("[UPLOAD ERROR] Invalid file provided.");
    }

    const {
      folder = "uploads",
      maxSize = 10 * 1024 * 1024,
      allowedTypes = [],
      verifyMagicBytes = false,
      allowDangerousExtensions = false,
    } = options;

    if (typeof file.size === "number" && file.size > maxSize) {
      throw new Error(`[UPLOAD ERROR] File size exceeds maximum limit of ${maxSize} bytes.`);
    }

    const normalizedAllowed = allowedTypes.map((t) => String(t).toLowerCase());
    const mimeType = String(file.type || "").toLowerCase();
    if (normalizedAllowed.length > 0 && !normalizedAllowed.includes(mimeType)) {
      throw new Error(`[UPLOAD ERROR] File type '${file.type}' is not allowed.`);
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    // Always enforce size against the real buffer length (file.size can be forged on custom objects).
    if (buffer.length === 0) {
      throw new Error("[UPLOAD ERROR] Provided file is empty (0 bytes).");
    }
    if (buffer.length > maxSize) {
      throw new Error(`[UPLOAD ERROR] File size exceeds maximum limit of ${maxSize} bytes.`);
    }

    if (verifyMagicBytes && mimeType) {
      const detected = this.detectMime(buffer);
      const canonicalDeclared = mimeType === "image/jpg" ? "image/jpeg" : mimeType;
      const officeZipTypes = new Set([
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      ]);
      const isCheckedBinary =
        canonicalDeclared === "image/png" ||
        canonicalDeclared === "image/jpeg" ||
        canonicalDeclared === "image/gif" ||
        canonicalDeclared === "image/webp" ||
        canonicalDeclared === "application/pdf" ||
        canonicalDeclared === "application/zip" ||
        canonicalDeclared === "application/gzip";
      const matches =
        detected === canonicalDeclared ||
        (detected === "application/zip" && officeZipTypes.has(canonicalDeclared));
      if (isCheckedBinary && !matches) {
        throw new Error(
          `[UPLOAD ERROR] File content does not match declared MIME type '${file.type}' (detected: '${detected || "unknown"}').`
        );
      }
    }

    const originalName = file.name || "upload.bin";
    const mappedExt = MIME_EXTENSIONS[mimeType] || "";
    let ext = mappedExt || sanitizeExtension(path.extname(originalName));
    if (!ext) ext = ".bin";

    if (!mappedExt && BLOCKED_EXTENSIONS.has(ext) && !allowDangerousExtensions) {
      throw new Error(
        `[UPLOAD ERROR] File extension '${ext}' is not allowed for security reasons. ` +
          "Pass { allowDangerousExtensions: true } only if you serve uploads with a safe Content-Type and nosniff."
      );
    }

    const safe = safeFolder(folder);
    const filename = `${randomUUID()}${ext}`;

    const destDir = this.getDestination(safe);
    const targetPath = path.join(destDir, filename);

    // "wx" fails instead of overwriting if the file already exists.
    await fs.promises.writeFile(targetPath, buffer, { flag: "wx" });

    const publicUrl = `/${safe}/${filename}`.replace(/\/+/g, "/");

    return {
      filename,
      url: publicUrl,
      path: targetPath,
      size: buffer.length,
      mimeType: file.type,
    };
  }

  /**
   * Safely deletes an uploaded file given its filename or public URL (e.g. "/uploads/abc.png" or "abc.png").
   * Rejects path traversal and returns `true` when deleted or `false` if not found.
   * @param {string} urlOrFilename
   * @param {Object} [options={}]
   * @param {string} [options.folder="uploads"]
   * @returns {Promise<boolean>}
   */
  static async delete(urlOrFilename, options = {}) {
    const { folder = "uploads" } = options;
    if (!urlOrFilename || typeof urlOrFilename !== "string") return false;

    const { safe, baseDir } = resolveBaseDir(folder);
    let rel = urlOrFilename.trim().replace(/^\/+/, "");
    const prefix = `${safe}/`;
    if (rel.startsWith(prefix)) {
      rel = rel.slice(prefix.length);
    }

    const segments = rel.split("/").filter(Boolean);
    if (segments.length === 0) return false;
    for (const seg of segments) {
      if (seg === "." || seg === ".." || /[\\/\0]/.test(seg) || seg.startsWith(".")) {
        throw new Error(`[UPLOAD ERROR] Invalid file path '${urlOrFilename}'.`);
      }
    }

    const filePath = resolveSafeDestination(baseDir, segments.join("/"));
    try {
      await fs.promises.unlink(filePath);
      return true;
    } catch (err) {
      if (err?.code === "ENOENT") return false;
      throw err;
    }
  }

  /**
   * Multer disk storage for Express or custom server routes.
   * @param {string} [folder="uploads"]
   * @returns {*}
   */
  static storage(folder = "uploads", options = {}) {
    this._ensureMulter();
    const dest = this.getDestination(folder);
    const { allowDangerousExtensions = false } = options;

    return multer.diskStorage({
      destination: (req, file, cb) => cb(null, dest),
      filename: (req, file, cb) => {
        const mimeType = String(file.mimetype || "").toLowerCase();
        const mappedExt = MIME_EXTENSIONS[mimeType] || "";
        let ext = mappedExt || sanitizeExtension(path.extname(file.originalname || ""));
        if (!ext) ext = ".bin";
        if (!mappedExt && BLOCKED_EXTENSIONS.has(ext) && !allowDangerousExtensions) {
          return cb(new Error(`[UPLOAD ERROR] File extension '${ext}' is not allowed for security reasons.`));
        }
        cb(null, `${randomUUID()}${ext}`);
      },
    });
  }

  /**
   * Multer instance with file size and type filters.
   * @param {Object} [options={}]
   * @returns {*}
   */
  static disk(options = {}) {
    this._ensureMulter();
    const {
      folder = "uploads",
      maxSize,
      fileSize,
      allowedTypes = [],
      allowDangerousExtensions = false,
    } = options;
    const limit = fileSize ?? maxSize ?? 10485760;

    return multer({
      storage: this.storage(folder, { allowDangerousExtensions }),
      limits: { fileSize: limit },
      fileFilter: (req, file, cb) => {
        if (allowedTypes.length > 0 && !allowedTypes.includes(file.mimetype)) {
          return cb(new Error("File type not allowed"), false);
        }
        cb(null, true);
      },
    });
  }

  /**
   * Serves a previously uploaded file from a Route Handler.
   * Supports ETag (`304 Not Modified`) and HTTP `Range` (`206 Partial Content`) when `options.request` is passed.
   * @param {string|string[]} relativePath - Path segments after the folder.
   * @param {Object} [options={}]
   * @param {string} [options.folder="uploads"]
   * @param {string} [options.cacheControl="public, max-age=86400"]
   * @param {Request} [options.request] - Optional incoming Request for ETag/Range support
   * @returns {Promise<Response>}
   */
  static async serve(relativePath, options = {}) {
    const { folder = "uploads", cacheControl = "public, max-age=86400", request = null } = options;
    const notFound = () => new Response("Not Found", { status: 404, headers: { "Content-Type": "text/plain" } });

    const segments = (Array.isArray(relativePath) ? relativePath : String(relativePath || "").split("/"))
      .map((segment) => String(segment))
      .filter((segment) => segment.length > 0);
    if (segments.length === 0) return notFound();
    for (const segment of segments) {
      if (segment === "." || segment === ".." || /[\\/\0]/.test(segment) || segment.startsWith(".")) {
        return notFound();
      }
    }

    let baseDir;
    try {
      baseDir = resolveBaseDir(folder).baseDir;
    } catch {
      return notFound();
    }

    let filePath;
    try {
      filePath = resolveSafeDestination(baseDir, segments.join("/"));
    } catch {
      return notFound();
    }

    let stat;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      return notFound();
    }
    if (!stat.isFile()) return notFound();

    const ext = path.extname(filePath).toLowerCase();
    const mimeType = EXTENSION_MIME[ext] || "application/octet-stream";
    const etag = `W/"${stat.size}-${Math.floor(stat.mtimeMs)}"`;

    const baseHeaders = {
      "Content-Type": mimeType,
      "Cache-Control": cacheControl,
      "Accept-Ranges": "bytes",
      ETag: etag,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Content-Disposition": INLINE_TYPES.has(mimeType)
        ? "inline"
        : `attachment; filename="${path.basename(filePath).replace(/"/g, "")}"`,
    };

    if (request && typeof request.headers?.get === "function") {
      const ifNoneMatch = request.headers.get("if-none-match");
      if (ifNoneMatch && ifNoneMatch.trim() === etag) {
        return new Response(null, { status: 304, headers: baseHeaders });
      }

      const rangeHeader = request.headers.get("range");
      if (rangeHeader && rangeHeader.startsWith("bytes=")) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
        if (match) {
          const total = stat.size;
          let start = match[1] ? Number.parseInt(match[1], 10) : NaN;
          let end = match[2] ? Number.parseInt(match[2], 10) : NaN;

          if (Number.isNaN(start) && !Number.isNaN(end)) {
            // Suffix range: bytes=-500
            start = Math.max(0, total - end);
            end = total - 1;
          } else {
            if (Number.isNaN(start)) start = 0;
            if (Number.isNaN(end) || end >= total) end = total - 1;
          }

          if (start < 0 || start > end || start >= total) {
            return new Response("Range Not Satisfiable", {
              status: 416,
              headers: { "Content-Range": `bytes */${total}` },
            });
          }

          const chunkSize = end - start + 1;
          const stream = Readable.toWeb(fs.createReadStream(filePath, { start, end }));
          return new Response(stream, {
            status: 206,
            headers: {
              ...baseHeaders,
              "Content-Range": `bytes ${start}-${end}/${total}`,
              "Content-Length": String(chunkSize),
            },
          });
        }
      }
    }

    const stream = Readable.toWeb(fs.createReadStream(filePath));
    return new Response(stream, {
      status: 200,
      headers: {
        ...baseHeaders,
        "Content-Length": String(stat.size),
      },
    });
  }

  static url(filename, folder = "uploads") {
    const name = String(filename || "");
    if (!name || /[\\/]/.test(name) || name.includes("..")) {
      throw new Error(`[UPLOAD ERROR] Invalid filename '${filename}'.`);
    }
    return `/${safeFolder(folder)}/${name}`.replace(/\/+/g, "/");
  }
}

export { Upload };
export default Upload;
