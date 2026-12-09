/**
 * Stage C1 – environment checks, preflight reporting, and the production 500 response.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const good = {
  NODE_ENV: "test",
  SESSION_SECRET: "config-test-session-secret-123456789012",
  SETTINGS_ENCRYPTION_KEY: "config-test-encryption-key-123456789012",
};
// Explicit empty values stop a developer's local .env from filling them in.
const run = (args, env) =>
  spawnSync(process.execPath, args, {
    cwd: root,
    env: { PATH: process.env.PATH, ...env },
    encoding: "utf8",
    timeout: 20_000,
  });

test("preflight reports a bad configuration and still runs its other checks", () => {
  const result = run(["src/preflight.js"], { ...good, SESSION_SECRET: "short" });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /PASS {2}Node\.js version/);
  assert.match(result.stdout, /FAIL {2}Configuration \(\.env\):.*SESSION_SECRET/);
  assert.match(result.stdout, /PASS {2}SQLite \(Node\.js built-in\)/);
  assert.match(result.stdout, /problem\(s\) found/);
});

test("preflight reports unsafe production settings by name", () => {
  const result = run(["src/preflight.js"], {
    ...good,
    NODE_ENV: "production",
    APP_URL: "http://example.com",
  });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Unsafe production configuration: APP_URL must be https/);
});

test("preflight reports an unreadable database instead of crashing", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "padisite-preflight-"));
  const file = path.join(dir, "broken.db");
  writeFileSync(file, "this is not a database".repeat(100));
  const result = run(["src/preflight.js"], { ...good, PADISITE_DATABASE_PATH: file });
  rmSync(dir, { recursive: true, force: true });
  assert.match(result.stdout, /FAIL {2}Email delivery/);
  assert.match(result.stdout, /problem\(s\) found/);
});

test("the server still refuses to start on a bad configuration", () => {
  const result = run(["-e", "import('./src/config/env.js')"], { ...good, SESSION_SECRET: "short" });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Invalid environment configuration:\s+- SESSION_SECRET/);
});

test("an unexpected error in production reveals neither its message nor a stack", () => {
  const script = `
    const { errorHandler } = await import('./src/middleware/error.js');
    let sent;
    const res = { headersSent: false, status(c) { this.code = c; return this; }, json(b) { sent = [this.code, b]; } };
    errorHandler(new Error('secret internal detail'), {}, res, () => {});
    console.log(JSON.stringify(sent));`;
  const result = run(["--input-type=module", "-e", script], {
    ...good,
    NODE_ENV: "production",
    APP_URL: "https://example.com",
  });
  assert.deepEqual(JSON.parse(result.stdout.trim().split("\n").at(-1)), [
    500,
    { error: { code: "INTERNAL_ERROR", message: "Something went wrong. Please try again." } },
  ]);
});
