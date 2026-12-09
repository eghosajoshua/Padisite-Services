/**
 * Generic admin CRUD for simple resources (categories, hosting plans, domain plans, coupons) with
 * audit logging.
 */
import { z } from "zod";
import { db, tx } from "../db/connection.js";
import { uniqueSlug } from "../utils/slug.js";
import { notFound, badRequest, conflict } from "../utils/errors.js";
import { audit } from "../services/audit.service.js";
import {
  storeImage,
  deleteImage,
  discardUploads,
} from "../services/storage.service.js";

const bool = z.boolean().transform((b) => (b ? 1 : 0));
const text = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const money = z.number().int().min(0).max(100_000_000);
const int = z.number().int().min(0).max(100000);
const list = z
  .array(z.string().trim().min(1).max(300))
  .max(40)
  .transform((a) => JSON.stringify(a));
const date = z
  .string()
  .trim()
  .refine((s) => !Number.isNaN(Date.parse(s)), "Invalid date")
  .transform((s) => new Date(s).toISOString());

/**
 * Declarative CRUD for the simple admin-managed tables. Each resource: table, zod schema (whitelists writable columns),
 * default ordering and an optional "beforeSave" hook. Everything else stays in dedicated controllers.
 */
/**
 * Hosting and domain plans are referenced by orders (development requests, invoices, subscriptions).
 * Development requests keep a bare plan id with no foreign key, so deleting a referenced plan would
 * leave a paid order that can no longer be fulfilled (BUG-2). Refuse the delete instead; the plan can be
 * switched off ("Active" off) to hide it from the store while existing orders keep working.
 */
function planInUseGuard(kind, tables) {
  return (plan) => {
    const used = tables.some(
      ([table, col]) =>
        db.prepare(`SELECT 1 FROM ${table} WHERE ${col} = ? LIMIT 1`).get(plan.id) !== undefined,
    );
    if (used) {
      throw conflict(
        `This ${kind} plan is used by existing orders, so it can't be deleted. Turn off "Active" to hide it from the store instead.`,
        "PLAN_IN_USE",
      );
    }
  };
}

const resources = {
  categories: {
    table: "categories",
    order: "sort_order, name, id",
    schema: z.object({
      name: z.string().trim().min(1).max(100),
      slug: z.string().trim().max(100).optional(),
      description: text(1000),
      is_active: bool.default(true),
      sort_order: int.optional(),
    }),
    beforeSave: (d, id) => {
      const current = id
        ? db.prepare("SELECT sort_order FROM categories WHERE id = ?").get(id)
        : null;
      return {
        ...d,
        slug: uniqueSlug("categories", d.slug || d.name, id),
        sort_order:
          d.sort_order ??
          current?.sort_order ??
          db
            .prepare(
              "SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM categories",
            )
            .get().n,
      };
    },
    extra: `, (SELECT COUNT(*) FROM templates t WHERE t.category_id = categories.id) AS template_count`,
  },
  services: {
    table: "services",
    order: "sort_order, id",
    schema: z.object({
      name: z.string().trim().min(1).max(150),
      description: text(2000),
      type: z.enum(["setup", "customization", "other"]).default("setup"),
      price: money,
      template_id: z.number().int().positive().nullable().default(null),
      is_required: bool.default(false),
      is_active: bool.default(true),
      sort_order: int.default(0),
    }),
    extra: `, (SELECT name FROM templates t WHERE t.id = services.template_id) AS template_name`,
  },
  "hosting-plans": {
    table: "hosting_plans",
    beforeDelete: planInUseGuard("hosting", [
      ["development_requests", "hosting_plan_id"],
      ["hosting_subscriptions", "hosting_plan_id"],
      ["invoices", "hosting_plan_id"],
    ]),
    order: "sort_order, id",
    schema: z.object({
      name: z.string().trim().min(1).max(150),
      price: money,
      is_active: bool.default(true),
      sort_order: int.optional(),
    }),
    beforeSave: (d, id) => {
      const current = id
        ? db
            .prepare("SELECT period_days FROM hosting_plans WHERE id = ?")
            .get(id)
        : null;
      return {
        ...d,
        period_days: current?.period_days ?? 365,
        sort_order:
          d.sort_order ??
          (id == null
            ? db
                .prepare(
                  "SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM hosting_plans",
                )
                .get().n
            : (db
                .prepare("SELECT sort_order FROM hosting_plans WHERE id = ?")
                .get(id)?.sort_order ?? 0)),
      };
    },
  },
  "domain-plans": {
    table: "domain_plans",
    beforeDelete: planInUseGuard("domain", [
      ["development_requests", "domain_plan_id"],
      ["domain_subscriptions", "domain_plan_id"],
      ["invoices", "domain_plan_id"],
    ]),
    order: "sort_order, id",
    schema: z.object({
      tld: z
        .string()
        .trim()
        .toLowerCase()
        .regex(
          /^\.[a-z0-9-]+(?:\.[a-z0-9-]+)*$/,
          "Enter an extension like .com or .co.uk.",
        ),
      price: money,
      is_active: bool.default(true),
      sort_order: int.optional(),
    }),
    beforeSave: (d, id) => ({
      ...d,
      sort_order:
        d.sort_order ??
        (id == null
          ? db
              .prepare(
                "SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM domain_plans",
              )
              .get().n
          : (db
              .prepare("SELECT sort_order FROM domain_plans WHERE id = ?")
              .get(id)?.sort_order ?? 0)),
    }),
  },
  coupons: {
    table: "coupons",
    order: "id DESC",
    schema: z
      .object({
        code: z
          .string()
          .trim()
          .toUpperCase()
          .regex(/^[A-Z0-9_-]{3,32}$/, "3-32 letters, numbers, - or _"),
        type: z.enum(["percent", "fixed"]),
        value: z.number().int().min(1).max(100_000_000),
        min_amount: money.default(0),
        max_uses: z.number().int().min(1).nullable().default(null),
        per_user_limit: z.number().int().min(1).nullable().default(null),
        starts_at: date.nullish().transform((v) => v || null),
        expires_at: date.nullish().transform((v) => v || null),
        is_active: bool.default(true),
      })
      .refine((c) => c.type !== "percent" || c.value <= 100, {
        message: "Percent must be 1-100",
        path: ["value"],
      }),
  },
};

const parseRow = (name, row) => {
  if (!row) return row;
  const out = { ...row };
  for (const k of Object.keys(out)) if (k.startsWith("is_")) out[k] = !!out[k];
  if (name === "hosting-plans") {
    delete out.description;
    delete out.features;
  }
  return out;
};

export const crudSchemas = Object.fromEntries(
  Object.entries(resources).map(([k, r]) => [k, r.schema]),
);
export const resourceNames = Object.keys(resources);

export const hostingPlanOrderSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length),
});

export const categoryOrderSchema = z.object({
  ids: z
    .array(z.number().int().positive())
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length),
});

export function reorderCategories(req, res) {
  const currentIds = db
    .prepare("SELECT id FROM categories ORDER BY sort_order, name, id")
    .all()
    .map((row) => row.id);
  const requestedIds = req.body.ids;
  if (
    requestedIds.length !== currentIds.length ||
    requestedIds.some((id) => !currentIds.includes(id))
  )
    throw badRequest("Category order does not match the current list.");

  tx(() => {
    const update = db.prepare(
      "UPDATE categories SET sort_order = ? WHERE id = ?",
    );
    requestedIds.forEach((id, index) => update.run(index, id));
  });
  audit({
    actorId: req.user.id,
    action: "categories.reorder",
    entity: "categories",
    after: { ids: requestedIds },
    ip: req.ip,
  });
  res.json({ ok: true });
}

export function reorderHostingPlans(req, res) {
  const currentIds = db
    .prepare("SELECT id FROM hosting_plans ORDER BY sort_order, id")
    .all()
    .map((row) => row.id);
  const requestedIds = req.body.ids;
  if (
    requestedIds.length !== currentIds.length ||
    requestedIds.some((id) => !currentIds.includes(id))
  )
    throw badRequest("Hosting plan order does not match the current list.");

  tx(() => {
    const update = db.prepare(
      "UPDATE hosting_plans SET sort_order = ? WHERE id = ?",
    );
    requestedIds.forEach((id, index) => update.run(index, id));
  });
  audit({
    actorId: req.user.id,
    action: "hosting-plans.reorder",
    entity: "hosting-plans",
    after: { ids: requestedIds },
    ip: req.ip,
  });
  res.json({ ok: true });
}

export function crud(name) {
  const r = resources[name];
  const get = (id) =>
    db
      .prepare(`SELECT * ${r.extra ?? ""} FROM ${r.table} WHERE id = ?`)
      .get(id);
  const writeCols = (d) => Object.keys(d).filter((k) => d[k] !== undefined);
  return {
    list: (req, res) =>
      res.json({
        items: db
          .prepare(
            `SELECT * ${r.extra ?? ""} FROM ${r.table} ORDER BY ${r.order}`,
          )
          .all()
          .map((x) => parseRow(name, x)),
      }),
    get(req, res) {
      const row = get(req.params.id);
      if (!row) throw notFound();
      res.json({ item: parseRow(name, row) });
    },
    create(req, res) {
      const d = r.beforeSave ? r.beforeSave(req.body, null) : req.body;
      const cols = writeCols(d);
      const id = db
        .prepare(
          `INSERT INTO ${r.table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`,
        )
        .run(...cols.map((c) => d[c])).lastInsertRowid;
      audit({
        actorId: req.user.id,
        action: `${name}.create`,
        entity: name,
        entityId: id,
        after: d,
        ip: req.ip,
      });
      res.status(201).json({ item: parseRow(name, get(id)) });
    },
    update(req, res) {
      const before = get(req.params.id);
      if (!before) throw notFound();
      const d = r.beforeSave ? r.beforeSave(req.body, before.id) : req.body;
      const cols = writeCols(d);
      db.prepare(
        `UPDATE ${r.table} SET ${cols.map((c) => `${c} = ?`).join(",")} WHERE id = ?`,
      ).run(...cols.map((c) => d[c]), before.id);
      audit({
        actorId: req.user.id,
        action: `${name}.update`,
        entity: name,
        entityId: before.id,
        before,
        after: d,
        ip: req.ip,
      });
      res.json({ item: parseRow(name, get(before.id)) });
    },
    remove(req, res) {
      const before = get(req.params.id);
      if (!before) throw notFound();
      r.beforeDelete?.(before);
      if (before.image_path) deleteImage(before.image_path);
      db.prepare(`DELETE FROM ${r.table} WHERE id = ?`).run(before.id);
      audit({
        actorId: req.user.id,
        action: `${name}.delete`,
        entity: name,
        entityId: before.id,
        before,
        ip: req.ip,
      });
      res.json({ ok: true });
    },
  };
}

export const categoryImage = {
  async upload(req, res) {
    const c = db
      .prepare("SELECT * FROM categories WHERE id = ?")
      .get(req.params.id);
    if (!c) {
      discardUploads(req.files ?? []);
      throw notFound();
    }
    const f = req.files?.[0];
    if (!f) throw badRequest("Choose an image.");
    let p;
    try {
      p = await storeImage(f);
    } finally {
      discardUploads(req.files);
    }
    if (c.image_path) deleteImage(c.image_path);
    db.prepare("UPDATE categories SET image_path = ? WHERE id = ?").run(
      p,
      c.id,
    );
    audit({
      actorId: req.user.id,
      action: "categories.image",
      entity: "categories",
      entityId: c.id,
      ip: req.ip,
    });
    res.status(201).json({ image_path: p });
  },
};
