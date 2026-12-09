/**
 * Data access for login sessions.
 */
import { db } from '../db/connection.js';
import { nowIso } from '../utils/time.js';

export const sessionsRepo = {
  create: ({ tokenHash, userId, csrfToken, ip, userAgent, expiresAt }) =>
    db.prepare(`INSERT INTO sessions (token_hash, user_id, csrf_token, ip, user_agent, expires_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(tokenHash, userId, csrfToken, ip ?? null, userAgent ?? null, expiresAt),
  findValid: (tokenHash) => db.prepare(`
    SELECT s.id AS session_id, s.csrf_token, s.expires_at, u.*
    FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ? AND s.expires_at > ?`).get(tokenHash, nowIso()),
  deleteByHash: (tokenHash) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash),
  deleteAllForUser: (userId) => db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId),
  deleteOthers: (userId, keepId) => db.prepare('DELETE FROM sessions WHERE user_id = ? AND id != ?').run(userId, keepId),
  purgeExpired: () => db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIso()),
};
