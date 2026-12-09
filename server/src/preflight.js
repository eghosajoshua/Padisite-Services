/**
 * Pre-deploy checklist (`npm run preflight`): verifies env, database, storage and payment
 * configuration.
 */
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { checkEnv, loadEnvFiles } from "./config/envCheck.js";

/**
 * Run this on the server BEFORE going live: `npm run preflight`.
 * Checks the things that most often break on shared hosting (Node version, built-in SQLite, writable folders, config).
 */
const results = [];
const check = (name, fn) => {
  try {
    const msg = fn();
    results.push({ ok: true, name, msg });
  } catch (e) {
    results.push({ ok: false, name, msg: e.message });
  }
};

const major = Number(process.versions.node.split(".")[0]);
const minor = Number(process.versions.node.split(".")[1]);
check("Node.js version", () => {
  if (major < 22 || (major === 22 && minor < 16))
    throw new Error(
      `Node ${process.versions.node} is too old. Select Node 22.16 or newer (needed for the SQLite backup API).`,
    );
  return process.versions.node;
});

// config/env.js exits the process on a bad .env, so validate first and only import it when safe.
loadEnvFiles();
const config = checkEnv(process.env);
results.push({
  ok: Boolean(config.env),
  name: "Configuration (.env)",
  msg: config.env
    ? `NODE_ENV=${config.env.NODE_ENV}`
    : `${config.title}: ${config.problems.join("; ")}`,
});
const envMod = config.env ? await import("./config/env.js") : null;

check("SQLite (Node.js built-in)", () => {
  const d = new DatabaseSync(":memory:");
  d.exec("CREATE TABLE t (x INTEGER); INSERT INTO t VALUES (1)");
  if (d.prepare("SELECT x FROM t").get().x !== 1)
    throw new Error("query failed");
  d.close();
  return "loads and runs";
});

if (envMod) {
  const { databasePath, storageDir, clientDistDir, env } = envMod;
  check("Database folder is writable", () => {
    if (databasePath === ":memory:") return "in-memory";
    const dir = path.dirname(databasePath);
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, `.write-test-${process.pid}`);
    fs.writeFileSync(probe, "ok");
    fs.rmSync(probe);
    return dir;
  });
  check("SQLite WAL mode works on this disk", () => {
    const dir = path.dirname(
      databasePath === ":memory:" ? storageDir : databasePath,
    );
    fs.mkdirSync(dir, { recursive: true });
    const f = path.join(dir, `.wal-test-${process.pid}.db`);
    const d = new DatabaseSync(f);
    d.exec("PRAGMA journal_mode = WAL");
    const mode = d.prepare("PRAGMA journal_mode").get().journal_mode;
    d.close();
    for (const x of ["", "-wal", "-shm"]) fs.rmSync(f + x, { force: true });
    if (mode !== "wal")
      throw new Error(
        `journal mode is "${mode}" (works, but slower under load)`,
      );
    return "wal";
  });
  check("Storage folders are writable", () => {
    for (const sub of ["files", "public/images", "uploads/tmp"]) {
      const d = path.join(storageDir, sub);
      fs.mkdirSync(d, { recursive: true });
      const p = path.join(d, `.w-${process.pid}`);
      fs.writeFileSync(p, "ok");
      fs.rmSync(p);
    }
    return storageDir;
  });
  check("Built client is present", () => {
    if (!fs.existsSync(path.join(clientDistDir, "index.html")))
      throw new Error(
        `${clientDistDir} has no index.html. Build the client and upload its dist folder there.`,
      );
    return clientDistDir;
  });
  check("Public URL", () => {
    if (env.NODE_ENV === "production" && !env.APP_URL.startsWith("https://"))
      throw new Error("APP_URL must start with https://");
    return env.APP_URL;
  });
  // The settings store opens the database, so it is loaded only now and its failure is reported.
  let settingsRepo, loadError;
  try {
    ({ settingsRepo } = await import("./repositories/settings.repo.js"));
  } catch (e) {
    loadError = e;
  }
  check("Email delivery", () => {
    if (loadError) throw new Error(`Cannot open the database: ${loadError.message}`);
    const provider = settingsRepo.get("email_provider") || "console";
    if (provider === "console")
      throw new Error(
        'Email provider is "Console": customers will NOT receive emails. Configure SMTP in Admin → Settings.',
      );
    return provider;
  });
}

let failed = 0;
for (const r of results) {
  console.log(
    `${r.ok ? "PASS" : "FAIL"}  ${r.name}${r.msg ? `: ${r.msg}` : ""}`,
  );
  if (!r.ok) failed++;
}
console.log(
  failed
    ? `\n${failed} problem(s) found. Fix them before going live.`
    : "\nAll checks passed.",
);
process.exit(failed ? 1 : 0);
