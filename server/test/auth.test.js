/**
 * Stage C2 – authentication over real HTTP: registration, email verification, login, sessions, password
 * reset and activation, password and email change, suspension, CSRF, role guards, rate limits and
 * account-enumeration safety.
 */
import assert from "node:assert/strict";
import { after, test } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const testDir = mkdtempSync(path.join(tmpdir(), "padisite-auth-test-"));
Object.assign(process.env, {
  NODE_ENV: "test",
  APP_URL: "http://localhost:5173",
  SESSION_SECRET: "auth-test-session-secret-1234567890",
  SETTINGS_ENCRYPTION_KEY: "auth-test-encryption-key-1234567890",
  BCRYPT_COST: "4", // keeps the suite fast; the hashing code path is identical
  PADISITE_DATABASE_PATH: path.join(testDir, "test.sqlite"),
});

const { createApp } = await import("../src/app.js");
const { db } = await import("../src/db/connection.js");
const { authService } = await import("../src/services/auth.service.js");
const { usersRepo } = await import("../src/repositories/users.repo.js");
const { outbox } = await import("../src/services/email/index.js");
const { sha256 } = await import("../src/utils/crypto.js");
const { default: bcrypt } = await import("bcryptjs");

const server = createApp().listen(0);
const base = `http://127.0.0.1:${server.address().port}/api`;

after(() => {
  server.closeAllConnections();
  server.close();
  db.close();
  rmSync(testDir, { recursive: true, force: true });
});

const PASSWORD = "correct horse battery";
let counter = 0;
const uniqueEmail = (label = "user") => `${label}${++counter}@example.com`;

/** Minimal cookie-aware client. `client.csrf` is filled in by login(). */
function makeClient() {
  const client = {
    cookie: null,
    csrf: null,
    async call(method, url, { body, headers = {}, csrf = true, raw } = {}) {
      const res = await fetch(base + url, {
        method,
        signal: AbortSignal.timeout(5000), // a handler that never answers must fail the test
        headers: {
          ...(client.cookie ? { cookie: client.cookie } : {}),
          ...(client.csrf && csrf ? { "x-csrf-token": client.csrf } : {}),
          ...(body !== undefined || raw !== undefined
            ? { "content-type": "application/json" }
            : {}),
          ...headers,
        },
        body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
      });
      const text = await res.text();
      return {
        status: res.status,
        body: text ? JSON.parse(text) : null,
        setCookie: res.headers.get("set-cookie"),
      };
    },
    async login(email, password = PASSWORD) {
      const res = await client.call("POST", "/auth/login", {
        body: { email, password },
      });
      if (res.status === 200) {
        client.cookie = res.setCookie.split(";")[0];
        client.csrf = res.body.csrfToken;
      }
      return res;
    },
  };
  return client;
}

const anon = () => makeClient();

/** The newest email of a template sent to an address, and the token in its link. */
function lastMail(to, subjectPart) {
  const mail = [...outbox]
    .reverse()
    .find((m) => m.to === to && (!subjectPart || m.subject.includes(subjectPart)));
  return mail ?? null;
}
const tokenFrom = (mail) => decodeURIComponent(/token=([^\s"&]+)/.exec(mail.text)[1]);
const mailsTo = (to) => outbox.filter((m) => m.to === to);

/** Registers and verifies an account through the real endpoints. */
async function makeVerifiedUser(label = "user", password = PASSWORD) {
  const email = uniqueEmail(label);
  const res = await anon().call("POST", "/auth/register", {
    body: { email, password, name: "Test User" },
  });
  assert.equal(res.status, 202);
  const verify = await anon().call("POST", "/auth/verify-email", {
    body: { token: tokenFrom(lastMail(email, "Confirm your email")) },
  });
  assert.equal(verify.status, 200);
  return email;
}

const userRow = (email) => usersRepo.findByEmail(email);
const sessionCount = (email) =>
  db.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id = ?").get(userRow(email).id).n;

// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

test("register creates an unverified account, stores a hash, and sends one verification email", async () => {
  const email = uniqueEmail("reg");
  const res = await anon().call("POST", "/auth/register", {
    body: { email: email.toUpperCase(), password: PASSWORD, name: "  Ada  ", phone: "+234 801 234 5678" },
  });
  assert.equal(res.status, 202);
  assert.equal(res.body.ok, true);

  const user = userRow(email);
  assert.ok(user, "email is stored case-insensitively");
  assert.equal(user.email, email, "email is normalised to lower case");
  assert.equal(user.name, "Ada", "name is trimmed");
  assert.equal(user.role, "customer");
  assert.equal(user.status, "active");
  assert.equal(user.email_verified_at, null);
  assert.notEqual(user.password_hash, PASSWORD);
  assert.ok(await bcrypt.compare(PASSWORD, user.password_hash));

  const mails = mailsTo(email);
  assert.equal(mails.length, 1);
  assert.match(mails[0].subject, /Confirm your email/);
});

test("register rejects invalid input with 422 and creates nothing", async () => {
  const bad = [
    { email: "not-an-email", password: PASSWORD, name: "A" },
    { email: uniqueEmail(), password: "short", name: "A" },
    { email: uniqueEmail(), password: PASSWORD, name: "   " },
    { email: uniqueEmail(), password: PASSWORD, name: "A", phone: "call me" },
    { email: uniqueEmail(), password: "x".repeat(129), name: "A" },
    { password: PASSWORD, name: "A" },
  ];
  const before = db.prepare("SELECT COUNT(*) AS n FROM users").get().n;
  for (const body of bad) {
    const res = await anon().call("POST", "/auth/register", { body });
    assert.equal(res.status, 422, JSON.stringify(body));
    assert.equal(res.body.error.code, "VALIDATION_ERROR");
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, before);
});

test("passwords longer than bcrypt can hash (72 bytes) are refused instead of silently truncated", async () => {
  const email = uniqueEmail("long");
  const tooLong = await anon().call("POST", "/auth/register", {
    body: { email, password: "a".repeat(73), name: "A" },
  });
  assert.equal(tooLong.status, 422);
  // 40 two-byte characters = 80 bytes but only 40 characters.
  const multibyte = await anon().call("POST", "/auth/register", {
    body: { email, password: "é".repeat(40), name: "A" },
  });
  assert.equal(multibyte.status, 422);
  const ok = await anon().call("POST", "/auth/register", {
    body: { email, password: "a".repeat(72), name: "A" },
  });
  assert.equal(ok.status, 202);
});

test("registering an email that already has an account answers identically and sends 'account exists'", async () => {
  const email = await makeVerifiedUser("dup");
  const fresh = await anon().call("POST", "/auth/register", {
    body: { email: uniqueEmail("fresh"), password: PASSWORD, name: "A" },
  });
  const dup = await anon().call("POST", "/auth/register", {
    body: { email, password: "another password", name: "Mallory" },
  });
  assert.equal(dup.status, fresh.status);
  assert.deepEqual(dup.body, fresh.body, "no account enumeration through the response");
  assert.match(lastMail(email).subject, /already have an account/);
  // the existing account was not touched
  assert.ok(await bcrypt.compare(PASSWORD, userRow(email).password_hash));
  assert.notEqual(userRow(email).name, "Mallory");
});

test("two simultaneous registrations of one email both answer 202 and create exactly one account", async () => {
  const email = uniqueEmail("race");
  const body = { email, password: PASSWORD, name: "Racer" };
  const results = await Promise.all([
    anon().call("POST", "/auth/register", { body }),
    anon().call("POST", "/auth/register", { body }),
    anon().call("POST", "/auth/register", { body }),
  ]);
  assert.deepEqual(results.map((r) => r.status), [202, 202, 202]);
  const n = db.prepare("SELECT COUNT(*) AS n FROM users WHERE email = ?").get(email).n;
  assert.equal(n, 1);
  const subjects = mailsTo(email).map((m) => m.subject);
  assert.equal(subjects.filter((s) => /Confirm your email/.test(s)).length, 1);
  assert.equal(subjects.filter((s) => /already have an account/.test(s)).length, 2);
});

test("registering over a guest shell account sends an activation email and keeps the shell", async () => {
  const email = uniqueEmail("shell");
  const shell = authService.ensureShellAccount(email, { name: "Guest" });
  assert.equal(shell.password_hash, null);
  const res = await anon().call("POST", "/auth/register", {
    body: { email, password: "attacker chosen", name: "Someone" },
  });
  assert.equal(res.status, 202);
  assert.match(lastMail(email).subject, /Set a password/);
  assert.equal(userRow(email).password_hash, null, "registration cannot set a password on a shell account");
});

// ---------------------------------------------------------------------------------------------
// Email verification
// ---------------------------------------------------------------------------------------------

test("verify-email: success, repeat of a used link, garbage, and expired tokens", async () => {
  const email = uniqueEmail("verify");
  await anon().call("POST", "/auth/register", { body: { email, password: PASSWORD, name: "V" } });
  const token = tokenFrom(lastMail(email, "Confirm your email"));

  const garbage = await anon().call("POST", "/auth/verify-email", {
    body: { token: "g".repeat(40) },
  });
  assert.equal(garbage.status, 400);
  assert.equal(garbage.body.error.code, "INVALID_TOKEN");
  const short = await anon().call("POST", "/auth/verify-email", { body: { token: "short" } });
  assert.equal(short.status, 422);
  assert.equal(userRow(email).email_verified_at, null);

  const ok = await anon().call("POST", "/auth/verify-email", { body: { token } });
  assert.equal(ok.status, 200);
  assert.ok(userRow(email).email_verified_at);

  // A mail app that pre-fetches the link, or a double click, must not show an error afterwards.
  const again = await anon().call("POST", "/auth/verify-email", { body: { token } });
  assert.equal(again.status, 200);

  // Expired
  const email2 = uniqueEmail("verify-exp");
  await anon().call("POST", "/auth/register", { body: { email: email2, password: PASSWORD, name: "V" } });
  const token2 = tokenFrom(lastMail(email2, "Confirm your email"));
  db.prepare("UPDATE auth_tokens SET expires_at = ? WHERE token_hash = ?").run(
    new Date(Date.now() - 1000).toISOString(),
    sha256(token2),
  );
  const expired = await anon().call("POST", "/auth/verify-email", { body: { token: token2 } });
  assert.equal(expired.status, 400);
  assert.equal(userRow(email2).email_verified_at, null);
});

test("a used link does not verify someone whose account is still unverified (no replay across accounts)", async () => {
  // Token consumed by a password reset (which also verifies) must not be reusable via verify-email.
  const email = uniqueEmail("replay");
  await anon().call("POST", "/auth/register", { body: { email, password: PASSWORD, name: "R" } });
  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const resetToken = tokenFrom(lastMail(email, "Reset your password"));
  const wrongPurpose = await anon().call("POST", "/auth/verify-email", { body: { token: resetToken } });
  assert.equal(wrongPurpose.status, 400, "a reset token is not an email-verification token");
  assert.equal(userRow(email).email_verified_at, null);
});

test("a newer verification email invalidates the older link", async () => {
  const email = uniqueEmail("resend");
  await anon().call("POST", "/auth/register", { body: { email, password: PASSWORD, name: "R" } });
  const first = tokenFrom(lastMail(email, "Confirm your email"));
  const res = await anon().call("POST", "/auth/resend-verification", { body: { email } });
  assert.equal(res.status, 202);
  const second = tokenFrom(lastMail(email, "Confirm your email"));
  assert.notEqual(first, second);
  const old = await anon().call("POST", "/auth/verify-email", { body: { token: first } });
  assert.equal(old.status, 400);
  const fresh = await anon().call("POST", "/auth/verify-email", { body: { token: second } });
  assert.equal(fresh.status, 200);
});

test("resend-verification answers the same for unknown, verified and unverified emails; sends only when useful", async () => {
  const verified = await makeVerifiedUser("rv");
  const unknown = uniqueEmail("nobody");
  const unverified = uniqueEmail("unv");
  await anon().call("POST", "/auth/register", { body: { email: unverified, password: PASSWORD, name: "U" } });

  const sentBefore = outbox.length;
  const answers = [];
  for (const email of [unknown, verified, unverified])
    answers.push(await anon().call("POST", "/auth/resend-verification", { body: { email } }));
  assert.ok(answers.every((a) => a.status === 202));
  assert.deepEqual(answers[0].body, answers[1].body);
  assert.deepEqual(answers[1].body, answers[2].body);
  assert.equal(outbox.length - sentBefore, 1, "only the unverified account gets a mail");
  assert.equal(mailsTo(unknown).length, 0);
});

// ---------------------------------------------------------------------------------------------
// Login, sessions, logout
// ---------------------------------------------------------------------------------------------

test("login: success sets an httpOnly cookie, returns a CSRF token, hides the hash, and stores only a hashed session token", async () => {
  const email = await makeVerifiedUser("login");
  const c = makeClient();
  const res = await c.login(email.toUpperCase());
  assert.equal(res.status, 200);
  assert.equal(res.body.user.email, email);
  assert.equal(res.body.user.role, "customer");
  assert.equal(res.body.user.emailVerified, true);
  assert.ok(res.body.csrfToken.length >= 20);
  assert.equal(JSON.stringify(res.body).includes("password_hash"), false);
  assert.equal(JSON.stringify(res.body).includes("$2"), false, "no bcrypt hash in the response");

  assert.match(res.setCookie, /^pp_session=/);
  assert.match(res.setCookie, /HttpOnly/i);
  assert.match(res.setCookie, /SameSite=Lax/i);
  assert.match(res.setCookie, /Path=\//);
  assert.match(res.setCookie, /Max-Age=\d+/i, "persistent cookie bounded by the session TTL");

  const rawToken = res.setCookie.split(";")[0].split("=")[1];
  const row = db.prepare("SELECT token_hash FROM sessions WHERE user_id = ?").get(userRow(email).id);
  assert.notEqual(row.token_hash, rawToken);
  assert.equal(row.token_hash, sha256(rawToken));

  const me = await c.call("GET", "/auth/me");
  assert.equal(me.body.user.email, email);
  assert.equal(me.body.csrfToken, res.body.csrfToken);
});

test("login failures: unknown email, wrong password, shell account and bad input are indistinguishable or 422", async () => {
  const email = await makeVerifiedUser("badlogin");
  const shell = uniqueEmail("shell-login");
  authService.ensureShellAccount(shell);

  const wrong = await anon().call("POST", "/auth/login", { body: { email, password: "nope nope nope" } });
  const unknown = await anon().call("POST", "/auth/login", { body: { email: uniqueEmail("ghost"), password: PASSWORD } });
  const passwordless = await anon().call("POST", "/auth/login", { body: { email: shell, password: PASSWORD } });
  for (const r of [wrong, unknown, passwordless]) {
    assert.equal(r.status, 401);
    assert.equal(r.body.error.code, "BAD_CREDENTIALS");
    assert.equal(r.setCookie, null);
  }
  assert.equal(wrong.body.error.message, unknown.body.error.message);
  assert.equal(wrong.body.error.message, passwordless.body.error.message);

  assert.equal((await anon().call("POST", "/auth/login", { body: { email: "bad", password: "x" } })).status, 422);
  assert.equal((await anon().call("POST", "/auth/login", { body: { email } })).status, 422);
  assert.equal((await anon().call("POST", "/auth/login", { raw: "{not json" })).status, 400);
  assert.equal(sessionCount(email), 0);
});

test("login without a verified email is refused with EMAIL_NOT_VERIFIED, but only after the password is right", async () => {
  const email = uniqueEmail("unverified-login");
  await anon().call("POST", "/auth/register", { body: { email, password: PASSWORD, name: "U" } });
  const wrong = await anon().call("POST", "/auth/login", { body: { email, password: "wrong wrong wrong" } });
  assert.equal(wrong.body.error.code, "BAD_CREDENTIALS", "does not reveal that the account exists");
  const right = await anon().call("POST", "/auth/login", { body: { email, password: PASSWORD } });
  assert.equal(right.status, 403);
  assert.equal(right.body.error.code, "EMAIL_NOT_VERIFIED");
  assert.equal(sessionCount(email), 0);
});

test("logout deletes the session server-side and clears the cookie; the old cookie is dead", async () => {
  const email = await makeVerifiedUser("logout");
  const c = makeClient();
  await c.login(email);
  const oldCookie = c.cookie;
  const out = await c.call("POST", "/auth/logout");
  assert.equal(out.status, 200);
  assert.match(out.setCookie, /pp_session=;/);
  assert.equal(sessionCount(email), 0);

  const replay = makeClient();
  replay.cookie = oldCookie;
  const me = await replay.call("GET", "/auth/me");
  assert.deepEqual(me.body, { user: null, csrfToken: null });
  assert.equal((await replay.call("PATCH", "/account/profile", { body: { name: "x" } })).status, 401);

  // logging out with no session is harmless
  assert.equal((await anon().call("POST", "/auth/logout")).status, 200);
});

test("logout requires the CSRF token for a signed-in session", async () => {
  const email = await makeVerifiedUser("logout-csrf");
  const c = makeClient();
  await c.login(email);
  const res = await c.call("POST", "/auth/logout", { csrf: false });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "BAD_CSRF");
  assert.equal(sessionCount(email), 1, "a cross-site request cannot sign the user out");
});

test("sessions: expired, tampered and malformed cookies are treated as signed out", async () => {
  const email = await makeVerifiedUser("expiry");
  const c = makeClient();
  await c.login(email);
  assert.equal((await c.call("GET", "/auth/me")).body.user.email, email);

  const tampered = makeClient();
  tampered.cookie = c.cookie + "x";
  assert.equal((await tampered.call("GET", "/auth/me")).body.user, null);
  const junk = makeClient();
  junk.cookie = "pp_session=%E0%A4%A";
  assert.equal((await junk.call("GET", "/auth/me")).status, 200);

  db.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = ?").run(
    new Date(Date.now() - 1000).toISOString(),
    userRow(email).id,
  );
  assert.equal((await c.call("GET", "/auth/me")).body.user, null);
  const protectedCall = await c.call("PATCH", "/account/profile", { body: { name: "late" } });
  assert.equal(protectedCall.status, 401);
  assert.equal(protectedCall.body.error.code, "UNAUTHENTICATED");
});

test("session lifetime follows SESSION_TTL_DAYS", async () => {
  const email = await makeVerifiedUser("ttl");
  const c = makeClient();
  await c.login(email);
  const row = db.prepare("SELECT expires_at FROM sessions WHERE user_id = ?").get(userRow(email).id);
  const days = (Date.parse(row.expires_at) - Date.now()) / 86_400_000;
  assert.ok(days > 13.9 && days <= 14, `expected ~14 days, got ${days}`);
});

// ---------------------------------------------------------------------------------------------
// Forgot / reset password and shell-account activation
// ---------------------------------------------------------------------------------------------

test("forgot-password answers the same for known and unknown emails and only mails real accounts", async () => {
  const email = await makeVerifiedUser("forgot");
  const ghost = uniqueEmail("ghost");
  const a = await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const b = await anon().call("POST", "/auth/forgot-password", { body: { email: ghost } });
  assert.equal(a.status, 202);
  assert.deepEqual(a.body, b.body);
  assert.match(lastMail(email).subject, /Reset your password/);
  assert.equal(mailsTo(ghost).length, 0);
  assert.equal((await anon().call("POST", "/auth/forgot-password", { body: { email: "nope" } })).status, 422);
});

test("password reset: token is single-use, the new password works, the old one stops, every session is signed out", async () => {
  const email = await makeVerifiedUser("reset");
  const s1 = makeClient();
  const s2 = makeClient();
  await s1.login(email);
  await s2.login(email);
  assert.equal(sessionCount(email), 2);

  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const token = tokenFrom(lastMail(email, "Reset your password"));

  const weak = await anon().call("POST", "/auth/reset-password", { body: { token, password: "short" } });
  assert.equal(weak.status, 422);
  assert.equal(sessionCount(email), 2, "a rejected reset changes nothing and does not burn the token");

  const ok = await anon().call("POST", "/auth/reset-password", { body: { token, password: "a brand new password" } });
  assert.equal(ok.status, 200);
  assert.equal(sessionCount(email), 0, "sign out everywhere");
  assert.equal((await s1.call("GET", "/auth/me")).body.user, null);

  const replay = await anon().call("POST", "/auth/reset-password", { body: { token, password: "yet another password" } });
  assert.equal(replay.status, 400);
  assert.equal(replay.body.error.code, "INVALID_TOKEN");

  assert.equal((await makeClient().login(email, PASSWORD)).status, 401);
  assert.equal((await makeClient().login(email, "yet another password")).status, 401);
  assert.equal((await makeClient().login(email, "a brand new password")).status, 200);
});

test("reset-password: expired, unknown and wrong-purpose tokens are refused", async () => {
  const email = await makeVerifiedUser("reset-bad");
  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const token = tokenFrom(lastMail(email, "Reset your password"));

  const unknown = await anon().call("POST", "/auth/reset-password", { body: { token: "u".repeat(43), password: PASSWORD } });
  assert.equal(unknown.status, 400);

  db.prepare("UPDATE auth_tokens SET expires_at = ? WHERE token_hash = ?").run(
    new Date(Date.now() - 1000).toISOString(),
    sha256(token),
  );
  const expired = await anon().call("POST", "/auth/reset-password", { body: { token, password: "new password here" } });
  assert.equal(expired.status, 400);
  assert.ok(await bcrypt.compare(PASSWORD, userRow(email).password_hash), "password unchanged");

  // an email-verification token must not reset a password
  const other = uniqueEmail("reset-purpose");
  await anon().call("POST", "/auth/register", { body: { email: other, password: PASSWORD, name: "P" } });
  const verifyToken = tokenFrom(lastMail(other, "Confirm your email"));
  const wrong = await anon().call("POST", "/auth/reset-password", { body: { token: verifyToken, password: "takeover password" } });
  assert.equal(wrong.status, 400);
  assert.ok(await bcrypt.compare(PASSWORD, userRow(other).password_hash));
});

test("a second reset request invalidates the first link", async () => {
  const email = await makeVerifiedUser("reset-twice");
  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const first = tokenFrom(lastMail(email, "Reset your password"));
  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const second = tokenFrom(lastMail(email, "Reset your password"));
  assert.notEqual(first, second);
  assert.equal((await anon().call("POST", "/auth/reset-password", { body: { token: first, password: "first link pass" } })).status, 400);
  assert.equal((await anon().call("POST", "/auth/reset-password", { body: { token: second, password: "second link pass" } })).status, 200);
});

test("two simultaneous uses of one reset link: exactly one wins", async () => {
  const email = await makeVerifiedUser("reset-race");
  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const token = tokenFrom(lastMail(email, "Reset your password"));
  const results = await Promise.all([
    anon().call("POST", "/auth/reset-password", { body: { token, password: "winner number one" } }),
    anon().call("POST", "/auth/reset-password", { body: { token, password: "winner number two" } }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 400]);
  const winner = results[0].status === 200 ? "winner number one" : "winner number two";
  assert.equal((await makeClient().login(email, winner)).status, 200);
});

test("guest shell account: activation link sets a password, verifies the email, and cannot be used twice", async () => {
  const email = uniqueEmail("activate");
  authService.ensureShellAccount(email, { name: "Guest Buyer" });
  assert.equal((await makeClient().login(email, PASSWORD)).status, 401);

  const forgot = await anon().call("POST", "/auth/forgot-password", { body: { email } });
  assert.equal(forgot.status, 202);
  const mail = lastMail(email, "Set a password");
  assert.ok(mail, "a shell account gets an activation email instead of a reset email");
  const token = tokenFrom(mail);

  const ok = await anon().call("POST", "/auth/reset-password", { body: { token, password: PASSWORD } });
  assert.equal(ok.status, 200);
  assert.ok(userRow(email).email_verified_at, "receiving the emailed link proves ownership");
  assert.equal((await makeClient().login(email, PASSWORD)).status, 200);
  assert.equal((await anon().call("POST", "/auth/reset-password", { body: { token, password: "second try pass" } })).status, 400);

  // resend-verification on a shell account also sends the activation mail
  const shell2 = uniqueEmail("activate-resend");
  authService.ensureShellAccount(shell2);
  await anon().call("POST", "/auth/resend-verification", { body: { email: shell2 } });
  assert.match(lastMail(shell2).subject, /Set a password/);
});

// ---------------------------------------------------------------------------------------------
// Profile, change password, change email (all need a session)
// ---------------------------------------------------------------------------------------------

test("account endpoints reject anonymous callers with 401", async () => {
  const calls = [
    ["PATCH", "/account/profile", { name: "x" }],
    ["POST", "/account/change-password", { currentPassword: "a", newPassword: "bbbbbbbb" }],
    ["POST", "/account/change-email", { newEmail: "a@b.co" }],
    ["GET", "/account/invoices"],
    ["GET", "/account/services"],
    ["GET", "/account/development-requests"],
  ];
  for (const [method, url, body] of calls) {
    const res = await anon().call(method, url, { body });
    assert.equal(res.status, 401, `${method} ${url}`);
    assert.equal(res.body.error.code, "UNAUTHENTICATED");
  }
});

test("profile update: trims, validates, never touches email or role", async () => {
  const email = await makeVerifiedUser("profile");
  const c = makeClient();
  await c.login(email);
  const ok = await c.call("PATCH", "/account/profile", {
    body: { name: "  New Name ", phone: "08012345678", role: "admin", email: "evil@example.com" },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.user.name, "New Name");
  assert.equal(ok.body.user.phone, "08012345678");
  assert.equal(ok.body.user.role, "customer");
  assert.equal(userRow(email).role, "customer");
  assert.equal(userRow(email).email, email);

  assert.equal((await c.call("PATCH", "/account/profile", { body: { name: "" } })).status, 422);
  assert.equal((await c.call("PATCH", "/account/profile", { body: { phone: "abc" } })).status, 422);
  // omitted fields are left alone
  const partial = await c.call("PATCH", "/account/profile", { body: { phone: "0700 000 000" } });
  assert.equal(partial.body.user.name, "New Name");
});

test("change-password: needs the current password, signs out other devices, keeps this one", async () => {
  const email = await makeVerifiedUser("chpw");
  const here = makeClient();
  const there = makeClient();
  await here.login(email);
  await there.login(email);

  const wrong = await here.call("POST", "/account/change-password", {
    body: { currentPassword: "not my password", newPassword: "fresh new password" },
  });
  assert.equal(wrong.status, 400);
  assert.equal(wrong.body.error.code, "BAD_CREDENTIALS");
  assert.equal((await makeClient().login(email, "fresh new password")).status, 401);

  const weak = await here.call("POST", "/account/change-password", {
    body: { currentPassword: PASSWORD, newPassword: "short" },
  });
  assert.equal(weak.status, 422);

  const ok = await here.call("POST", "/account/change-password", {
    body: { currentPassword: PASSWORD, newPassword: "fresh new password" },
  });
  assert.equal(ok.status, 200);
  assert.equal((await here.call("GET", "/auth/me")).body.user.email, email, "this session survives");
  assert.equal((await there.call("GET", "/auth/me")).body.user, null, "other sessions are revoked");
  assert.equal((await makeClient().login(email, PASSWORD)).status, 401);
  assert.equal((await makeClient().login(email, "fresh new password")).status, 200);
});

test("change-email: password required, same and taken addresses refused, nothing changes until the new address confirms", async () => {
  const email = await makeVerifiedUser("chem");
  const taken = await makeVerifiedUser("taken");
  const c = makeClient();
  await c.login(email);
  const target = uniqueEmail("newaddr");

  const noPw = await c.call("POST", "/account/change-email", { body: { newEmail: target } });
  assert.equal(noPw.status, 400);
  assert.equal(noPw.body.error.code, "BAD_CREDENTIALS");
  const badPw = await c.call("POST", "/account/change-email", { body: { newEmail: target, currentPassword: "bad bad bad" } });
  assert.equal(badPw.status, 400);
  const same = await c.call("POST", "/account/change-email", { body: { newEmail: email.toUpperCase(), currentPassword: PASSWORD } });
  assert.equal(same.body.error.code, "SAME_EMAIL");
  const inUse = await c.call("POST", "/account/change-email", { body: { newEmail: taken, currentPassword: PASSWORD } });
  assert.equal(inUse.status, 409);
  assert.equal(inUse.body.error.code, "EMAIL_IN_USE");
  assert.equal((await c.call("POST", "/account/change-email", { body: { newEmail: "nope", currentPassword: PASSWORD } })).status, 422);
  assert.equal(mailsTo(target).length, 0);

  const ok = await c.call("POST", "/account/change-email", { body: { newEmail: target, currentPassword: PASSWORD } });
  assert.equal(ok.status, 202);
  assert.equal(userRow(email).email, email, "unchanged until confirmed");
  assert.match(lastMail(target).subject, /Confirm your new email/);
  assert.ok(
    mailsTo(email).some((m) => !/Confirm your email/.test(m.subject)),
    "the old address is warned about the change",
  );
});

test("confirming an email change moves the account, verifies the new address, relinks guest records, and is single-use", async () => {
  const email = await makeVerifiedUser("chem2");
  const c = makeClient();
  await c.login(email);
  const target = uniqueEmail("moved");
  await c.call("POST", "/account/change-email", { body: { newEmail: target, currentPassword: PASSWORD } });
  const token = tokenFrom(lastMail(target, "Confirm your new email"));

  // A guest domain order placed under the old address before it belonged to an account.
  db.prepare(
    "INSERT INTO domain_subscriptions (user_id, email, tld_snapshot) VALUES (NULL, ?, '.com')",
  ).run(email);

  const res = await anon().call("POST", "/auth/verify-email", { body: { token } });
  assert.equal(res.status, 200);
  assert.equal(res.body.emailChanged, true);
  const moved = userRow(target);
  assert.ok(moved, "the account now lives under the new address");
  assert.equal(userRow(email), undefined, "the old address is free");
  assert.ok(moved.email_verified_at);
  assert.equal(
    db.prepare("SELECT user_id FROM domain_subscriptions WHERE email = ?").get(email).user_id,
    moved.id,
  );
  assert.equal((await makeClient().login(target, PASSWORD)).status, 200);
  assert.equal((await makeClient().login(email, PASSWORD)).status, 401);

  const replay = await anon().call("POST", "/auth/verify-email", { body: { token } });
  assert.equal(replay.status, 400, "a used email-change link is not an email-verify link");
});

test("a newer email-change request supersedes the older link; an expired link does nothing", async () => {
  const email = await makeVerifiedUser("chem3");
  const c = makeClient();
  await c.login(email);
  const a = uniqueEmail("first-choice");
  const b = uniqueEmail("second-choice");
  await c.call("POST", "/account/change-email", { body: { newEmail: a, currentPassword: PASSWORD } });
  const tokenA = tokenFrom(lastMail(a, "Confirm your new email"));
  await c.call("POST", "/account/change-email", { body: { newEmail: b, currentPassword: PASSWORD } });
  const tokenB = tokenFrom(lastMail(b, "Confirm your new email"));

  assert.equal((await anon().call("POST", "/auth/verify-email", { body: { token: tokenA } })).status, 400);
  assert.equal(userRow(email).email, email);

  db.prepare("UPDATE email_changes SET expires_at = ? WHERE token_hash = ?").run(
    new Date(Date.now() - 1000).toISOString(),
    sha256(tokenB),
  );
  assert.equal((await anon().call("POST", "/auth/verify-email", { body: { token: tokenB } })).status, 400);
  assert.equal(userRow(email).email, email);
});

test("an email change cannot take an address registered after the request was made", async () => {
  const email = await makeVerifiedUser("chem4");
  const c = makeClient();
  await c.login(email);
  const target = uniqueEmail("contested");
  await c.call("POST", "/account/change-email", { body: { newEmail: target, currentPassword: PASSWORD } });
  const token = tokenFrom(lastMail(target, "Confirm your new email"));
  usersRepo.create({ email: target, passwordHash: "x", verified: true }); // someone else registers it first
  const res = await anon().call("POST", "/auth/verify-email", { body: { token } });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, "EMAIL_IN_USE");
  assert.equal(userRow(email).email, email);
});

// ---------------------------------------------------------------------------------------------
// Suspension and roles
// ---------------------------------------------------------------------------------------------

async function makeAdmin(role = "admin") {
  const email = uniqueEmail(role);
  usersRepo.create({ email, passwordHash: await bcrypt.hash(PASSWORD, 4), name: role, role, verified: true });
  const c = makeClient();
  assert.equal((await c.login(email)).status, 200);
  return { email, client: c };
}

test("suspending an account kills its sessions at once and blocks login (after a correct password); reinstating restores access", async () => {
  const email = await makeVerifiedUser("susp");
  const customer = makeClient();
  await customer.login(email);
  const { client: admin } = await makeAdmin("admin");

  const res = await admin.call("PATCH", `/admin/users/${userRow(email).id}/status`, {
    body: { status: "suspended", reason: "test" },
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(sessionCount(email), 0);
  assert.equal((await customer.call("GET", "/auth/me")).body.user, null);

  const wrong = await makeClient().login(email, "wrong wrong wrong");
  assert.equal(wrong.body.error.code, "BAD_CREDENTIALS", "no suspension status leak without the password");
  const blocked = await makeClient().login(email);
  assert.equal(blocked.status, 403);
  assert.equal(blocked.body.error.code, "ACCOUNT_SUSPENDED");

  // a suspended account with a still-valid session row (e.g. created before the suspension) is ignored
  const sneaky = authService.createSession(userRow(email), {});
  const viaCookie = makeClient();
  viaCookie.cookie = `pp_session=${sneaky.token}`;
  assert.equal((await viaCookie.call("GET", "/auth/me")).body.user, null);

  await admin.call("PATCH", `/admin/users/${userRow(email).id}/status`, { body: { status: "active" } });
  assert.equal((await makeClient().login(email)).status, 200);
});

test("a suspended account can still receive a reset link but cannot sign in with the new password", async () => {
  const email = await makeVerifiedUser("susp-reset");
  authService.setSuspended(userRow(email).id, true);
  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const token = tokenFrom(lastMail(email, "Reset your password"));
  assert.equal((await anon().call("POST", "/auth/reset-password", { body: { token, password: "reset while suspended" } })).status, 200);
  const res = await makeClient().login(email, "reset while suspended");
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, "ACCOUNT_SUSPENDED");
});

test("role guard: anonymous 401, customer 403, staff and admin 200 on an admin route; roles are read live from the database", async () => {
  assert.equal((await anon().call("GET", "/admin/ping")).status, 401);

  const email = await makeVerifiedUser("rg");
  const customer = makeClient();
  await customer.login(email);
  const denied = await customer.call("GET", "/admin/ping");
  assert.equal(denied.status, 403);
  assert.equal(denied.body.error.code, "FORBIDDEN");

  const staff = await makeAdmin("staff");
  const admin = await makeAdmin("admin");
  assert.equal((await staff.client.call("GET", "/admin/ping")).status, 200);
  assert.equal((await admin.client.call("GET", "/admin/ping")).status, 200);

  // demotion takes effect on the very next request, without waiting for a new login
  db.prepare("UPDATE users SET role = 'customer' WHERE email = ?").run(admin.email);
  assert.equal((await admin.client.call("GET", "/admin/ping")).status, 403);
  // and a customer cannot promote themselves through the profile endpoint
  await customer.call("PATCH", "/account/profile", { body: { role: "admin" } });
  assert.equal((await customer.call("GET", "/admin/ping")).status, 403);
});

test("admin-only account actions: staff are refused, nobody changes their own status, demotion signs the member out", async () => {
  await makeAdmin("admin"); // guarantees at least one admin exists before the main admin is looked up
  const mainRow = db.prepare("SELECT email FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1").get();
  const main = makeClient();
  assert.equal((await main.login(mainRow.email)).status, 200);
  const second = await makeAdmin("admin");
  const third = await makeAdmin("admin");
  const staff = await makeAdmin("staff");
  const idOf = (email) => userRow(email).id;

  const staffSuspends = await staff.client.call("PATCH", `/admin/users/${idOf(second.email)}/status`, { body: { status: "suspended" } });
  assert.equal(staffSuspends.status, 403, "status changes are admin-only at the route");
  assert.equal(userRow(second.email).status, "active");

  const self = await second.client.call("PATCH", `/admin/users/${idOf(second.email)}/status`, { body: { status: "suspended" } });
  assert.equal(self.status, 400);
  assert.equal(userRow(second.email).status, "active");

  // only the main (first) admin may change another admin's role
  const notMain = await second.client.call("PATCH", `/admin/staff/${idOf(third.email)}/role`, { body: { role: "staff" } });
  assert.equal(notMain.status, 403);
  assert.equal(notMain.body.error.code, "MAIN_ADMIN_ONLY");
  assert.equal(userRow(third.email).role, "admin");

  const demote = await main.call("PATCH", `/admin/staff/${idOf(second.email)}/role`, { body: { role: "staff" } });
  assert.equal(demote.status, 200, JSON.stringify(demote.body));
  assert.equal(sessionCount(second.email), 0, "demoted member is signed out");
  assert.equal((await second.client.call("GET", "/auth/me")).body.user, null);

  const again = makeClient();
  await again.login(second.email);
  assert.equal((await again.call("GET", "/admin/ping")).body.role, "staff");
  assert.equal((await again.call("PATCH", `/admin/users/${idOf(staff.email)}/status`, { body: { status: "suspended" } })).status, 403);
});

// ---------------------------------------------------------------------------------------------
// CSRF
// ---------------------------------------------------------------------------------------------

test("CSRF: signed-in state changes need the matching token; wrong, missing and other-session tokens are refused", async () => {
  const a = await makeVerifiedUser("csrf-a");
  const b = await makeVerifiedUser("csrf-b");
  const ca = makeClient();
  const cb = makeClient();
  await ca.login(a);
  await cb.login(b);

  const missing = await ca.call("PATCH", "/account/profile", { body: { name: "x" }, csrf: false });
  assert.equal(missing.status, 403);
  assert.equal(missing.body.error.code, "BAD_CSRF");
  const wrong = await ca.call("PATCH", "/account/profile", { body: { name: "x" }, csrf: false, headers: { "x-csrf-token": "wrong" } });
  assert.equal(wrong.body.error.code, "BAD_CSRF");
  const otherSession = await ca.call("PATCH", "/account/profile", { body: { name: "x" }, csrf: false, headers: { "x-csrf-token": cb.csrf } });
  assert.equal(otherSession.body.error.code, "BAD_CSRF");
  assert.notEqual(userRow(a).name, "x");

  const ok = await ca.call("PATCH", "/account/profile", { body: { name: "fine" } });
  assert.equal(ok.status, 200);
  // GET needs no token
  assert.equal((await ca.call("GET", "/auth/me", { csrf: false })).status, 200);
});

test("CSRF: a foreign Origin or Referer is refused, the app origin (and its www twin) is allowed", async () => {
  const email = await makeVerifiedUser("csrf-origin");
  const evil = await anon().call("POST", "/auth/login", {
    body: { email, password: PASSWORD },
    headers: { origin: "https://evil.example" },
  });
  assert.equal(evil.status, 403);
  assert.equal(evil.body.error.code, "BAD_ORIGIN");

  const evilReferer = await anon().call("POST", "/auth/login", {
    body: { email, password: PASSWORD },
    headers: { referer: "https://evil.example/page" },
  });
  assert.equal(evilReferer.body.error.code, "BAD_ORIGIN");

  const nullOrigin = await anon().call("POST", "/auth/login", { body: { email, password: PASSWORD }, headers: { origin: "null" } });
  assert.equal(nullOrigin.status, 403);

  const good = await anon().call("POST", "/auth/login", { body: { email, password: PASSWORD }, headers: { origin: "http://localhost:5173" } });
  assert.equal(good.status, 200);
  const www = await anon().call("POST", "/auth/login", { body: { email, password: PASSWORD }, headers: { origin: "http://www.localhost:5173" } });
  assert.equal(www.status, 200);
  const lookalike = await anon().call("POST", "/auth/login", { body: { email, password: PASSWORD }, headers: { origin: "http://localhost:5173.evil.example" } });
  assert.equal(lookalike.status, 403);
});

// ---------------------------------------------------------------------------------------------
// Storage hygiene and rate limits
// ---------------------------------------------------------------------------------------------

test("auth tokens are stored only as hashes and expire on schedule", async () => {
  const email = uniqueEmail("hygiene");
  await anon().call("POST", "/auth/register", { body: { email, password: PASSWORD, name: "H" } });
  const token = tokenFrom(lastMail(email, "Confirm your email"));
  const rows = db.prepare("SELECT * FROM auth_tokens WHERE user_id = ?").all(userRow(email).id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, sha256(token));
  assert.notEqual(rows[0].token_hash, token);
  const hours = (Date.parse(rows[0].expires_at) - Date.now()) / 3_600_000;
  assert.ok(hours > 23.9 && hours <= 24, "verification links last 24 hours");

  await anon().call("POST", "/auth/forgot-password", { body: { email } });
  const reset = db.prepare("SELECT expires_at FROM auth_tokens WHERE purpose = 'password_reset' AND user_id = ?").get(userRow(email).id);
  const minutes = (Date.parse(reset.expires_at) - Date.now()) / 60_000;
  assert.ok(minutes > 59 && minutes <= 60, "reset links last 1 hour");
});

test("rate limits: repeated login attempts and email requests answer 429 RATE_LIMITED", async () => {
  process.env.TEST_RATE_LIMIT = "1";
  try {
    const email = uniqueEmail("limited");
    let last;
    for (let i = 0; i < 21; i++)
      last = await anon().call("POST", "/auth/login", { body: { email, password: "guess guess guess" } });
    assert.equal(last.status, 429);
    assert.equal(last.body.error.code, "RATE_LIMITED");

    let mail;
    for (let i = 0; i < 7; i++)
      mail = await anon().call("POST", "/auth/forgot-password", { body: { email } });
    assert.equal(mail.status, 429);
    assert.equal(mail.body.error.code, "RATE_LIMITED");
  } finally {
    delete process.env.TEST_RATE_LIMIT;
  }
});
