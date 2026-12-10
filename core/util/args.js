/**
 * Lightweight CLI argument parser supporting:
 * - `--flag=value`
 * - `--flag value` (unless listed in `booleanFlags` or the next token starts with `-`)
 * - `--boolean-flag` / `-y` / `-h`
 * - `--` end-of-flags marker
 * - `command` (first non-flag argument) and `positional` (remaining non-flag arguments)
 *
 * @param {string[]} [argv=process.argv.slice(2)]
 * @param {Object} [options={}]
 * @param {string[]|Set<string>} [options.booleanFlags=[]]
 * @returns {{ command: string|undefined, positional: string[], flags: Record<string, string|boolean> }}
 */
export function parseArgs(argv = process.argv.slice(2), options = {}) {
  const booleans =
    options.booleanFlags instanceof Set
      ? options.booleanFlags
      : new Set(Array.isArray(options.booleanFlags) ? options.booleanFlags : []);

  const flags = {};
  const nonFlags = [];
  let stopParsingFlags = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = String(argv[i]);

    if (stopParsingFlags) {
      nonFlags.push(arg);
      continue;
    }

    if (arg === "--") {
      stopParsingFlags = true;
      continue;
    }

    if (arg.startsWith("--")) {
      const eqIdx = arg.indexOf("=");
      if (eqIdx !== -1) {
        const key = arg.slice(2, eqIdx);
        const val = arg.slice(eqIdx + 1);
        if (key) flags[key] = val;
        continue;
      }

      const key = arg.slice(2);
      if (!key) continue;

      if (booleans.has(key)) {
        flags[key] = true;
        continue;
      }

      const next = argv[i + 1];
      if (next !== undefined && !String(next).startsWith("-")) {
        flags[key] = String(next);
        i += 1;
      } else {
        flags[key] = true;
      }
      continue;
    }

    if (arg.startsWith("-") && arg.length > 1) {
      const short = arg.slice(1);
      if (short.length === 1) {
        if (booleans.has(short)) {
          flags[short] = true;
        } else {
          const next = argv[i + 1];
          if (next !== undefined && !String(next).startsWith("-")) {
            flags[short] = String(next);
            i += 1;
          } else {
            flags[short] = true;
          }
        }
      } else {
        for (const ch of short) {
          flags[ch] = true;
        }
      }
      continue;
    }

    nonFlags.push(arg);
  }

  const [command, ...positional] = nonFlags;
  return { command, positional, flags };
}

export default parseArgs;
