/**
 * Data access for single-use auth tokens (verify email, reset password, set password).
 */
import { db } from '../db/connection.js';
import { nowIso } from '../utils/time.js';

export const authTokensRepo = {
  create: ({ userId, purpose, tokenHash, expiresAt }) => {
    // one live token per user+purpose
    db.prepare('UPDATE auth_tokens SET used_at = ? WHERE user_id = ? AND purpose = ? AND used_at IS NULL').run(nowIso(), userId, purpose);
    db.prepare('INSERT INTO auth_tokens (user_id, purpose, token_hash, expires_at) VALUES (?, ?, ?, ?)').run(userId, purpose, tokenHash, expiresAt);
  },
  findUsable: (tokenHash, purposes) => {
    const marks = purposes.map(() => '?').join(',');
    return db.prepare(`SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose IN (${marks})
      AND used_at IS NULL AND expires_at > ?`).get(tokenHash, ...purposes, nowIso());
  },
  /** Finds a token by hash whether or not it was already used or has expired. */
  findAnyByHash: (tokenHash, purposes) => {
    const marks = purposes.map(() => '?').join(',');
    return db.prepare(`SELECT * FROM auth_tokens WHERE token_hash = ? AND purpose IN (${marks})`).get(tokenHash, ...purposes);
  },
  /** Atomic single-use consume: returns true only for the first caller. */
  consume: (id) => db.prepare('UPDATE auth_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL').run(nowIso(), id).changes === 1,
};
