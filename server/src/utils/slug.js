/**
 * Unique slug generation for catalog records.
 */
import { db } from '../db/connection.js';

export const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 80) || 'item';

/** Returns a slug unique within table (adds -2, -3 ... as needed). */
export function uniqueSlug(table, base, excludeId = null) {
  const root = slugify(base);
  let slug = root; let n = 2;
  const q = db.prepare(`SELECT 1 FROM ${table} WHERE slug = ? AND id != ?`);
  while (q.get(slug, excludeId ?? -1)) slug = `${root}-${n++}`;
  return slug;
}
