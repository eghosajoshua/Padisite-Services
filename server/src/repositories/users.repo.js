/**
 * Data access for users (never returns password hashes to callers).
 */
import { db } from '../db/connection.js';
import { nowIso } from '../utils/time.js';

const PUBLIC = 'id, email, name, phone, role, status, email_verified_at, created_at';

export const usersRepo = {
  findById: (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id),
  findByEmail: (email) => db.prepare('SELECT * FROM users WHERE email = ?').get(email),
  create: ({ email, passwordHash = null, name = null, phone = null, role = 'customer', verified = false }) => {
    const r = db.prepare(`INSERT INTO users (email, password_hash, name, phone, role, email_verified_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(email, passwordHash, name, phone, role, verified ? nowIso() : null);
    return usersRepo.findById(r.lastInsertRowid);
  },
  setPassword: (id, hash) =>
    db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(hash, nowIso(), id),
  markVerified: (id) =>
    db.prepare('UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?').run(nowIso(), nowIso(), id),
  updateProfile: (id, { name, phone }) =>
    db.prepare('UPDATE users SET name = COALESCE(?, name), phone = COALESCE(?, phone), updated_at = ? WHERE id = ?')
      .run(name ?? null, phone ?? null, nowIso(), id),
  setStatus: (id, status) =>
    db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(status, nowIso(), id),
  delete: (id) => db.prepare('DELETE FROM users WHERE id = ?').run(id),
  list: ({ limit = 50, offset = 0 } = {}) =>
    db.prepare(`SELECT ${PUBLIC} FROM users ORDER BY id DESC LIMIT ? OFFSET ?`).all(limit, offset),
};

export const toPublicUser = (u) => u && ({
  id: u.id, email: u.email, name: u.name, phone: u.phone, role: u.role,
  status: u.status, emailVerified: !!u.email_verified_at, hasPassword: !!u.password_hash,
});
