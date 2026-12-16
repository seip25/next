import path from "node:path";
import { fileURLToPath } from "node:url";
import { syncDesktopRoutes } from "@seip/nextjs/core/cli/desktop.js";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

syncDesktopRoutes({ cwd: rootDir });
