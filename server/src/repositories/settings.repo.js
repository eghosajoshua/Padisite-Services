/**
 * Key/value settings store with transparent encryption of secret values.
 */
import { db } from "../db/connection.js";
import { encrypt, decrypt } from "../utils/crypto.js";
import { nowIso } from "../utils/time.js";

export const settingsRepo = {
  get(key, fallback = null) {
    const r = db
      .prepare("SELECT value, is_secret FROM settings WHERE key = ?")
      .get(key);
    if (!r || r.value == null) return fallback;
    return r.is_secret ? decrypt(r.value) : r.value;
  },
  set(key, value, { secret = false } = {}) {
    const stored =
      value == null ? null : secret ? encrypt(value) : String(value);
    db.prepare(
      `INSERT INTO settings (key, value, is_secret, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, is_secret = excluded.is_secret, updated_at = excluded.updated_at`,
    ).run(key, stored, secret ? 1 : 0, nowIso());
  },
  /**
   * Stores a plain (non-secret) value only when the key has no row yet. Checks the ROW, not the value,
   * so a setting an admin cleared stays cleared. Returns true when it was added.
   */
  addIfMissing(key, value) {
    return (
      db
        .prepare(
          "INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO NOTHING",
        )
        .run(key, String(value), nowIso()).changes > 0
    );
  },
  delete(key) {
    db.prepare("DELETE FROM settings WHERE key = ?").run(key);
  },
  /** Never returns secret values. */
  getPublic(keys) {
    const out = {};
    for (const k of keys) {
      const r = db
        .prepare("SELECT value, is_secret FROM settings WHERE key = ?")
        .get(k);
      out[k] = r && !r.is_secret ? r.value : null;
    }
    return out;
  },
};
