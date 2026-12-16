import readline from "node:readline";
import { stdin as defaultInput, stdout as defaultOutput } from "node:process";

const YES = new Set(["s", "si", "sí", "y", "yes"]);
const NO = new Set(["n", "no"]);

/**
 * Minimal interactive prompter for the CLI (zero dependencies).
 * When `interactive` is false every question returns its default, so callers can use the same
 * code path for `--yes` / CI runs.
 *
 * @param {{ interactive?: boolean, input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream }} [options]
 */
export function createPrompter(options = {}) {
  const input = options.input || defaultInput;
  const output = options.output || defaultOutput;
  const interactive = options.interactive ?? Boolean(input.isTTY && output.isTTY);
  let rl = null;
  let muted = false;
  // Lines typed before a question was asked (e.g. piped input) are queued, not lost.
  const pending = [];
  let waiting = null;

  const ensure = () => {
    if (rl) return rl;
    rl = readline.createInterface({ input, output, terminal: Boolean(input.isTTY && output.isTTY) });
    const write = rl._writeToOutput?.bind(rl);
    if (write) {
      rl._writeToOutput = (str) => {
        if (!muted) return write(str);
        // Hidden input: keep line breaks, mask everything else.
        if (str.includes("\n") || str.includes("\r")) write("\n");
      };
    }
    rl.on("line", (line) => {
      if (waiting) {
        const resolve = waiting;
        waiting = null;
        resolve(line);
      } else {
        pending.push(line);
      }
    });
    rl.on("close", () => {
      if (waiting) {
        const resolve = waiting;
        waiting = null;
        resolve(null);
      }
    });
    return rl;
  };

  const readLine = (question) => {
    const r = ensure();
    output.write(question);
    if (pending.length > 0) {
      const line = pending.shift();
      if (!muted) output.write(`${line}\n`);
      return Promise.resolve(line);
    }
    if (r.closed) return Promise.resolve(null);
    return new Promise((resolve) => {
      waiting = resolve;
    });
  };

  return {
    interactive,

    /** Free text question; empty answer returns `fallback`. */
    async ask(question, fallback = "") {
      if (!interactive) return fallback;
      const suffix = fallback !== "" && fallback !== undefined && fallback !== null ? ` (${fallback})` : "";
      const ans = await readLine(`${question}${suffix}: `);
      if (ans === null) return fallback;
      const trimmed = ans.trim();
      return trimmed === "" ? fallback : trimmed;
    },

    /** Yes/no question (accepts s/si/sí/y/yes and n/no). */
    async confirm(question, defaultYes = true) {
      if (!interactive) return defaultYes;
      const hint = defaultYes ? "S/n" : "s/N";
      for (;;) {
        const ans = await readLine(`${question} (${hint}): `);
        if (ans === null) return defaultYes;
        const v = ans.trim().toLowerCase();
        if (v === "") return defaultYes;
        if (YES.has(v)) return true;
        if (NO.has(v)) return false;
        output.write("  Responde s o n.\n");
      }
    },

    /** Hidden input (passwords). Returns "" when not interactive. */
    async secret(question) {
      if (!interactive) return "";
      muted = true;
      try {
        const ans = await readLine(`${question}: `);
        return ans === null ? "" : ans;
      } finally {
        muted = false;
      }
    },

    close() {
      if (rl) {
        rl.close();
        rl = null;
      }
    },
  };
}

export default createPrompter;
