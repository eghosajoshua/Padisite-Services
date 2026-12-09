/**
 * Writes an audit-log row (who did what, before/after) for sensitive admin actions.
 */
import { db } from '../db/connection.js';

export function audit({ actorId, action, entity, entityId, before, after, reason, ip }) {
  db.prepare(`INSERT INTO audit_logs (actor_id, action, entity, entity_id, before_json, after_json, reason, ip)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(
    actorId ?? null, action, entity ?? null, entityId != null ? String(entityId) : null,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, reason ?? null, ip ?? null);
}
