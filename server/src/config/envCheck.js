/**
 * Reads the .env files and validates the environment WITHOUT exiting, so `preflight` can report
 * problems itself. The server uses this through config/env.js, which does exit.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";
import { z } from "zod";

const here = path.dirname(fileURLToPath(import.meta.url));

/** Loads the repo-root .env (and an optional server/.env). Real environment variables always win. */
export function loadEnvFiles() {
  dotenv.config({ path: path.resolve(here, "../../../.env") });
  dotenv.config({ path: path.resolve(here, "../../.env") });
}

const schema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  PORT: z
    .string()
    .regex(/^(\d+|\/.+)$/, "PORT must be a number or a socket path")
    .default("4000"),
  CRON_SECRET: z
    .string()
    .min(24, "CRON_SECRET must be at least 24 characters")
    .optional(),
  APP_URL: z
    .string()
    .url()
    .default("http://localhost:5173")
    .transform((value) => value.replace(/\/+$/, "")),
  API_URL: z.string().url().default("http://localhost:4000"),
  SESSION_SECRET: z.string().min(16),
  SETTINGS_ENCRYPTION_KEY: z.string().min(16),
  SESSION_TTL_DAYS: z.coerce.number().default(14),
  BCRYPT_COST: z.coerce.number().min(4).max(15).default(12),
  SEED_ADMIN_EMAIL: z.string().email().optional(),
  SEED_ADMIN_PASSWORD: z.string().min(6).optional(),
  SEED_ADMIN_NAME: z.string().default("Padisite Admin"),
});

/** Returns { env } when usable, otherwise { title, problems }. `warnings` never block startup. */
export function checkEnv(source) {
  const parsed = schema.safeParse(source);
  if (!parsed.success)
    return {
      title: "Invalid environment configuration",
      problems: parsed.error.issues.map(
        (issue) => `${issue.path.join(".")}: ${issue.message}`,
      ),
      warnings: [],
    };

  const env = parsed.data;
  const problems = [];
  const warnings = [];
  if (env.NODE_ENV === "production") {
    if (!env.APP_URL.startsWith("https://"))
      problems.push("APP_URL must be https in production");
    if (env.SESSION_SECRET.length < 32 || /change-me/i.test(env.SESSION_SECRET))
      problems.push("SESSION_SECRET must be a random 32+ char value");
    if (
      env.SETTINGS_ENCRYPTION_KEY.length < 32 ||
      /change-me/i.test(env.SETTINGS_ENCRYPTION_KEY)
    )
      problems.push("SETTINGS_ENCRYPTION_KEY must be a random 32+ char value");
    if (env.SESSION_SECRET === env.SETTINGS_ENCRYPTION_KEY)
      problems.push("SESSION_SECRET and SETTINGS_ENCRYPTION_KEY must differ");
    if (env.SEED_ADMIN_PASSWORD && env.SEED_ADMIN_PASSWORD.length < 10)
      problems.push(
        "SEED_ADMIN_PASSWORD must be at least 10 characters (or remove it after seeding)",
      );
    if (!env.CRON_SECRET)
      warnings.push(
        "CRON_SECRET is not set: external cron triggers are disabled (in-process timers still run).",
      );
  }
  return problems.length
    ? { title: "Unsafe production configuration", problems, warnings }
    : { env, problems, warnings };
}
