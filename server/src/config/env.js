/**
 * The validated environment. Exits early on a bad config (rules live in envCheck.js).
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkEnv, loadEnvFiles } from "./envCheck.js";

loadEnvFiles();
const result = checkEnv(process.env);
for (const warning of result.warnings) console.warn(`[config] ${warning}`);
if (!result.env) {
  console.error(`${result.title}:\n - ${result.problems.join("\n - ")}`);
  process.exit(1);
}

const serverRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../..",
);

export const env = result.env;
export const isProd = env.NODE_ENV === "production";
export const databasePath =
  process.env.PADISITE_DATABASE_PATH ??
  path.join(serverRoot, "data", "padisite.db");
export const storageDir = path.join(serverRoot, "storage");
/** The built SPA, next to the server folder. app.js serves it and preflight checks it. */
export const clientDistDir = path.resolve(serverRoot, "../dist");
