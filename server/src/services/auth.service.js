/**
 * Registration, login, sessions, email verification and password reset logic.
 */
import bcrypt from "bcryptjs";
import { env } from "../config/env.js";
import { db, tx } from "../db/connection.js";
import { audit } from "./audit.service.js";
import { usersRepo } from "../repositories/users.repo.js";
import { sessionsRepo } from "../repositories/sessions.repo.js";
import { authTokensRepo } from "../repositories/authTokens.repo.js";
import { randomToken, sha256 } from "../utils/crypto.js";
import { addDays, addMinutes } from "../utils/time.js";
import { AppError, unauthorized, forbidden } from "../utils/errors.js";
import { sendEmail } from "./email/index.js";
import { notifyTelegram } from "./telegram.service.js";

const hash = (pw) => bcrypt.hash(pw, env.BCRYPT_COST);
// Compared against when the email is unknown, so response time does not reveal which emails exist.
const DUMMY_HASH = bcrypt.hashSync("padisite-dummy-password", env.BCRYPT_COST);

function issueToken(userId, purpose, minutes) {
  const token = randomToken();
  authTokensRepo.create({
    userId,
    purpose,
    tokenHash: sha256(token),
    expiresAt: addMinutes(minutes),
  });
  return token;
}

export const authService = {
  /**
   * Always resolves the same way for the caller (no account enumeration).
   * - new email            -> unverified account + verification email
   * - passwordless shell   -> activation email (this is how guests claim purchases)
   * - existing account     -> "you already have an account" email
   */
  async register({ email, password, name, phone }) {
    // Hash first so that nothing is awaited between "does this email exist?" and the insert: two
    // simultaneous submissions (a double click) can no longer both pass the check and then collide on
    // the UNIQUE index. It also makes new and existing emails take the same time.
    const passwordHash = await hash(password);
    const existing = usersRepo.findByEmail(email);
    if (!existing) {
      const user = usersRepo.create({ email, passwordHash, name, phone });
      void notifyTelegram(
        "new_user",
        `New user registered\nEmail: ${user.email}`,
      );
      await sendEmail("verifyEmail", email, {
        token: issueToken(user.id, "email_verify", 24 * 60),
      });
    } else if (!existing.password_hash) {
      await this.sendActivation(existing);
    } else {
      await sendEmail("accountExists", email);
    }
  },

  /** Used by checkout (Phase 3/4): ensures a shell account exists for a guest email. Returns the user. */
  ensureShellAccount(email, { name = null, phone = null } = {}) {
    return (
      usersRepo.findByEmail(email) ?? usersRepo.create({ email, name, phone })
    );
  },

  async sendActivation(user) {
    await sendEmail("activateAccount", user.email, {
      token: issueToken(user.id, "account_activate", 7 * 24 * 60),
    });
  },

  async resendVerification(email) {
    const user = usersRepo.findByEmail(email);
    if (!user || user.email_verified_at) return;
    if (!user.password_hash) return this.sendActivation(user);
    await sendEmail("verifyEmail", email, {
      token: issueToken(user.id, "email_verify", 24 * 60),
    });
  },

  /**
   * Starts an email change. The new address must be confirmed from a link sent to it before anything changes,
   * and the old address gets a heads-up. The old address is kept in email_changes so admins can still see it.
   */
  async requestEmailChange(user, newEmail, currentPassword) {
    if (
      user.password_hash &&
      !(await bcrypt.compare(currentPassword ?? "", user.password_hash))
    )
      throw new AppError(400, "BAD_CREDENTIALS", "Your password is incorrect.");
    if (newEmail.toLowerCase() === user.email.toLowerCase())
      throw new AppError(
        400,
        "SAME_EMAIL",
        "That is already your email address.",
      );
    if (usersRepo.findByEmail(newEmail))
      throw new AppError(
        409,
        "EMAIL_IN_USE",
        "That email address is already in use.",
      );

    const token = randomToken();
    tx(() => {
      db.prepare(
        "UPDATE email_changes SET status = 'superseded' WHERE user_id = ? AND status = 'pending'",
      ).run(user.id);
      db.prepare(
        "INSERT INTO email_changes (user_id, old_email, new_email, token_hash, expires_at) VALUES (?, ?, ?, ?, ?)",
      ).run(user.id, user.email, newEmail, sha256(token), addMinutes(24 * 60));
    });
    await sendEmail("confirmEmailChange", newEmail, { token });
    try {
      await sendEmail("emailChangeNotice", user.email, { newEmail });
    } catch {
      /* the notice is best effort */
    }
  },

  /** Applies a pending email change. Returns false when the token is not an email-change token. */
  confirmEmailChange(token) {
    return tx(() => {
      const row = db
        .prepare(
          "SELECT * FROM email_changes WHERE token_hash = ? AND status = 'pending' AND expires_at > ?",
        )
        .get(sha256(token), new Date().toISOString());
      if (!row) return false;
      if (usersRepo.findByEmail(row.new_email))
        throw new AppError(
          409,
          "EMAIL_IN_USE",
          "That email address is already in use.",
        );
      const now = new Date().toISOString();
      db.prepare(
        "UPDATE users SET email = ?, email_verified_at = ?, updated_at = ? WHERE id = ?",
      ).run(row.new_email, now, now, row.user_id);
      db.prepare(
        "UPDATE email_changes SET status = 'confirmed', confirmed_at = ? WHERE id = ?",
      ).run(now, row.id);
      // Guest requests made under the old address now belong to this account.
      for (const table of [
        "development_requests",
        "hosting_subscriptions",
        "domain_subscriptions",
        "invoices",
      ])
        db.prepare(
          `UPDATE ${table} SET user_id = ? WHERE user_id IS NULL AND email = ?`,
        ).run(row.user_id, row.old_email);
      audit({
        actorId: row.user_id,
        action: "user.email.change",
        entity: "user",
        entityId: row.user_id,
        before: { email: row.old_email },
        after: { email: row.new_email },
        ip: null,
      });
      return true;
    });
  },

  /** Returns true when the token confirmed an email change, undefined for a normal email verification. */
  verifyEmail(token) {
    if (this.confirmEmailChange(token)) return true;
    const tokenHash = sha256(token);
    tx(() => {
      const t = authTokensRepo.findUsable(tokenHash, ["email_verify"]);
      if (t && authTokensRepo.consume(t.id)) {
        usersRepo.markVerified(t.user_id);
        return;
      }
      // The link was already used (double-click, page refresh, a mail app opening it first). The account is
      // already confirmed, so show success instead of "invalid or expired".
      const used = authTokensRepo.findAnyByHash(tokenHash, ["email_verify"]);
      if (used?.used_at && usersRepo.findById(used.user_id)?.email_verified_at)
        return;
      throw new AppError(
        400,
        "INVALID_TOKEN",
        "This link is invalid or has expired.",
      );
    });
  },

  async requestPasswordReset(email) {
    const user = usersRepo.findByEmail(email);
    if (!user) return;
    if (!user.password_hash) return this.sendActivation(user);
    await sendEmail("resetPassword", email, {
      token: issueToken(user.id, "password_reset", 60),
    });
  },

  /** Handles both password reset and shell-account activation. Receiving the emailed token proves email ownership. */
  async resetPassword(token, newPassword) {
    const pwHash = await hash(newPassword);
    return tx(() => {
      const t = authTokensRepo.findUsable(sha256(token), [
        "password_reset",
        "account_activate",
      ]);
      if (!t || !authTokensRepo.consume(t.id))
        throw new AppError(
          400,
          "INVALID_TOKEN",
          "This link is invalid or has expired.",
        );
      usersRepo.setPassword(t.user_id, pwHash);
      usersRepo.markVerified(t.user_id);
      sessionsRepo.deleteAllForUser(t.user_id); // sign out everywhere
    });
  },

  async login({ email, password, ip, userAgent }) {
    const user = usersRepo.findByEmail(email);
    const ok = await bcrypt.compare(
      password,
      user?.password_hash ?? DUMMY_HASH,
    );
    if (!user || !user.password_hash || !ok)
      throw unauthorized("Incorrect email or password.", "BAD_CREDENTIALS");
    if (user.status === "suspended")
      throw forbidden(
        "This account has been suspended. Contact support.",
        "ACCOUNT_SUSPENDED",
      );
    if (!user.email_verified_at)
      throw forbidden(
        "Confirm your email address before signing in.",
        "EMAIL_NOT_VERIFIED",
      );
    return this.createSession(user, { ip, userAgent });
  },

  createSession(user, { ip, userAgent } = {}) {
    const token = randomToken();
    const csrfToken = randomToken(24);
    sessionsRepo.create({
      tokenHash: sha256(token),
      userId: user.id,
      csrfToken,
      ip,
      userAgent,
      expiresAt: addDays(env.SESSION_TTL_DAYS),
    });
    return { token, csrfToken, user };
  },

  logout: (token) => sessionsRepo.deleteByHash(sha256(token)),
  resolveSession: (token) => sessionsRepo.findValid(sha256(token)),

  async changePassword(user, sessionId, currentPassword, newPassword) {
    if (
      !user.password_hash ||
      !(await bcrypt.compare(currentPassword, user.password_hash))
    )
      throw new AppError(
        400,
        "BAD_CREDENTIALS",
        "Your current password is incorrect.",
      );
    usersRepo.setPassword(user.id, await hash(newPassword));
    sessionsRepo.deleteOthers(user.id, sessionId);
  },

  setSuspended(userId, suspended) {
    usersRepo.setStatus(userId, suspended ? "suspended" : "active");
    if (suspended) sessionsRepo.deleteAllForUser(userId);
  },
};
