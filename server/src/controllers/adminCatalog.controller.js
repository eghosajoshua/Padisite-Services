/**
 * Admin catalog management: websites (templates), images, categories-related validation, publish
 * rules.
 */
import { z } from "zod";
import { db, tx } from "../db/connection.js";
import { uniqueSlug } from "../utils/slug.js";
import { badRequest, notFound } from "../utils/errors.js";
import { audit } from "../services/audit.service.js";
import {
  baseCurrency,
  developmentPrice,
  generalDiscount,
} from "../services/pricing.service.js";
import { settingsRepo } from "../repositories/settings.repo.js";
import {
  storeImage,
  deleteImage,
  discardUploads,
} from "../services/storage.service.js";

const bool = z.boolean().transform((b) => (b ? 1 : 0));
const strList = z.array(z.string().trim().min(1).max(300)).max(60);
const optText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

export const templateSchema = z
  .object({
    name: z.string().trim().min(2).max(150),
    slug: z.string().trim().max(120).optional(),
    category_id: z.number().int().positive().nullable().optional(),
    description: optText(10000),
    demo_url: z
      .union([
        z.literal(""),
        z
          .string()
          .trim()
          .max(500)
          .refine((u) => {
            try {
              return ["http:", "https:"].includes(new URL(u).protocol);
            } catch {
              return false;
            }
          }, "Use a full http(s) URL"),
      ])
      .nullish()
      .transform((v) => v || null),
    whats_included: strList.default([]),
    is_featured: bool.default(false),
    is_popular: bool.default(false),
    hosted_setup_price: z.number().int().min(0).max(100_000_00).default(0),
    discount_percent: z.number().int().min(0).max(100).nullable().default(null),
    discount_type: z.enum(["percent", "fixed"]).nullable().default(null),
    discount_amount: z
      .number()
      .int()
      .min(0)
      .max(100_000_00)
      .nullable()
      .default(null),
    status: z.enum(["draft", "published", "archived"]).default("draft"),
  })
  .superRefine((data, ctx) => {
    if (data.discount_type === "percent" && data.discount_percent == null)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discount_percent"],
        message: "Enter a percentage discount.",
      });
    if (data.discount_type === "fixed" && data.discount_amount == null)
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["discount_amount"],
        message: "Enter a fixed discount amount.",
      });
  });

function loadTemplate(id) {
  const t = db
    .prepare(
      "SELECT t.*, c.slug AS category_slug FROM templates t LEFT JOIN categories c ON c.id = t.category_id WHERE t.id = ?",
    )
    .get(id);
  if (!t) return null;
  const j = (s) => {
    try {
      return JSON.parse(s);
    } catch {
      return [];
    }
  };
  return {
    ...t,
    whats_included: j(t.whats_included),
    is_featured: !!t.is_featured,
    is_popular: !!t.is_popular,
    images: db
      .prepare(
        "SELECT id, path, kind, sort_order FROM template_images WHERE template_id = ? ORDER BY kind = 'thumbnail' DESC, sort_order, id",
      )
      .all(id),
  };
}

function assertPublishable(id) {
  const t = db
    .prepare("SELECT hosted_setup_price FROM templates WHERE id = ?")
    .get(id);
  if (!t || t.hosted_setup_price <= 0)
    throw badRequest(
      "Enter a website development price greater than zero before publishing.",
      "NOT_PUBLISHABLE",
    );
}

function saveTemplate(id, d, actor) {
  const slug = uniqueSlug("templates", d.slug || d.name, id);
  const vals = [
    d.category_id ?? null,
    d.name,
    slug,
    d.description,
    d.demo_url,
    JSON.stringify(d.whats_included),
    d.is_featured,
    d.is_popular,
    d.hosted_setup_price,
    d.discount_percent,
    d.discount_type,
    d.discount_amount,
    d.status,
  ];
  if (id == null) {
    id = db
      .prepare(
        `INSERT INTO templates (category_id, name, slug, description, demo_url,
      whats_included, is_featured, is_popular, hosted_setup_price, discount_percent, discount_type, discount_amount, status) VALUES (${vals.map(() => "?").join(",")})`,
      )
      .run(...vals).lastInsertRowid;
  } else {
    db.prepare(
      `UPDATE templates SET category_id=?, name=?, slug=?, description=?, demo_url=?,
      whats_included=?, is_featured=?, is_popular=?, hosted_setup_price=?, discount_percent=?, discount_type=?, discount_amount=?, status=?, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id=?`,
    ).run(...vals, id);
  }
  if (d.status === "published") assertPublishable(id);
  return id;
}

export const adminCatalogController = {
  list(req, res) {
    const { q, status, featured } = req.query;
    const rows = db
      .prepare(
        `SELECT t.id, t.name, t.slug, t.status, t.is_featured, t.is_popular, t.sales_count, t.created_at, t.domain_enabled, t.category_id, c.name AS category_name,
        t.hosted_setup_price AS min_price,
        (SELECT path FROM template_images i WHERE i.template_id = t.id ORDER BY kind = 'thumbnail' DESC, sort_order LIMIT 1) AS thumbnail
      FROM templates t LEFT JOIN categories c ON c.id = t.category_id
      WHERE (? IS NULL OR t.name LIKE ?) AND (? IS NULL OR t.status = ?) AND (? IS NULL OR t.is_featured = 1) ORDER BY t.id DESC`,
      )
      .all(
        q ?? null,
        `%${q ?? ""}%`,
        status ?? null,
        status ?? null,
        featured ? 1 : null,
      );
    res.json({
      templates: rows,
      counts: {
        ...Object.fromEntries(
          db
            .prepare(
              "SELECT status AS s, COUNT(*) AS n FROM templates GROUP BY status",
            )
            .all()
            .map((r) => [r.s, r.n]),
        ),
        featured: db
          .prepare("SELECT COUNT(*) AS n FROM templates WHERE is_featured = 1")
          .get().n,
      },
    });
  },
  get(req, res) {
    const t = loadTemplate(req.params.id);
    if (!t) throw notFound("Template not found.");
    res.json({ template: t });
  },
  create(req, res) {
    const id = tx(() =>
      saveTemplate(null, { ...req.body, status: "draft" }, req.user),
    );
    audit({
      actorId: req.user.id,
      action: "template.create",
      entity: "template",
      entityId: id,
      after: { name: req.body.name },
      ip: req.ip,
    });
    res.status(201).json({ template: loadTemplate(id) });
  },
  update(req, res) {
    const before = loadTemplate(req.params.id);
    if (!before) throw notFound("Template not found.");
    tx(() => saveTemplate(before.id, req.body, req.user));
    audit({
      actorId: req.user.id,
      action: "template.update",
      entity: "template",
      entityId: before.id,
      before: {
        status: before.status,
        hosted_setup_price: before.hosted_setup_price,
      },
      after: {
        status: req.body.status,
        hosted_setup_price: req.body.hosted_setup_price,
      },
      ip: req.ip,
    });
    res.json({ template: loadTemplate(before.id) });
  },
  adjustPrices(req, res) {
    const { amount, percent, scope, ids } = req.body;
    if (scope === "selected" && !ids.length)
      throw badRequest("Select at least one website.", "NO_SELECTION");

    // Either a flat amount (minor units) or a percentage, never both. Prices never drop below zero.
    const newPrice =
      percent != null
        ? "CAST(ROUND(hosted_setup_price * (1 + ? / 100.0)) AS INTEGER)"
        : "hosted_setup_price + ?";
    const result = tx(() => {
      const update = db.prepare(
        `UPDATE templates SET hosted_setup_price = MAX(${newPrice}, 0), updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE ? = 1 OR id IN (SELECT value FROM json_each(?))`,
      );
      return update.run(
        percent != null ? percent : amount,
        scope === "all" ? 1 : 0,
        JSON.stringify(scope === "selected" ? ids : []),
      );
    });

    audit({
      actorId: req.user.id,
      action: "template.prices.adjust",
      entity: "template",
      entityId: null,
      after: {
        amount: percent != null ? null : amount,
        percent: percent ?? null,
        scope,
        ids: scope === "selected" ? ids : null,
        changed: result.changes,
      },
      ip: req.ip,
    });
    res.json({ changed: result.changes });
  },
  /**
   * Everything the admin "Rate card" page needs in one read-only call: published website styles with their
   * live (discounted) development price, grouped by category, plus hosting, domains and the active discount.
   */
  rateCard(_req, res) {
    const j = (s) => {
      try {
        const v = JSON.parse(s);
        return Array.isArray(v) ? v : [];
      } catch {
        return [];
      }
    };
    const templates = db
      .prepare(
        `SELECT t.id, t.name, t.slug, t.description, t.demo_url, t.whats_included, t.is_featured, t.is_popular,
                t.hosted_setup_price, t.discount_type, t.discount_percent, t.discount_amount, t.sales_count,
                t.category_id, c.name AS category_name, c.sort_order AS category_order
           FROM templates t LEFT JOIN categories c ON c.id = t.category_id
          WHERE t.status = 'published' AND t.hosted_setup_price > 0
          ORDER BY COALESCE(c.sort_order, 99999), c.name, t.hosted_setup_price, t.name`,
      )
      .all()
      .map((t) => {
        const dev = developmentPrice(t.hosted_setup_price, {
          type: t.discount_type,
          percent: t.discount_percent,
          amount: t.discount_amount,
        });
        return {
          id: t.id,
          name: t.name,
          slug: t.slug,
          description: t.description,
          demo_url: t.demo_url,
          whats_included: j(t.whats_included),
          is_featured: !!t.is_featured,
          is_popular: !!t.is_popular,
          category_id: t.category_id,
          category_name: t.category_name ?? "Uncategorised",
          category_order: t.category_order ?? 99999,
          list_price: dev.originalPrice,
          price: dev.price,
          discount_type: dev.discountValue > 0 ? dev.discountType : null,
          discount_value: dev.discountValue,
        };
      });

    const groups = new Map();
    for (const t of templates) {
      const key = t.category_id ?? 0;
      if (!groups.has(key))
        groups.set(key, {
          category_id: t.category_id,
          name: t.category_name,
          description: null,
          sites: [],
        });
      groups.get(key).sites.push(t);
    }
    const catDesc = db.prepare("SELECT id, description FROM categories").all();
    const categories = [...groups.values()].map((g) => {
      const prices = g.sites.map((s) => s.price);
      const lists = g.sites.map((s) => s.list_price);
      const sum = (a) => a.reduce((n, v) => n + v, 0);
      const { sites: _sites, ...group } = g;
      return {
        ...group,
        description:
          catDesc.find((c) => c.id === g.category_id)?.description ?? null,
        count: g.sites.length,
        avg_price: Math.round(sum(prices) / prices.length),
        avg_list_price: Math.round(sum(lists) / lists.length),
        min_price: Math.min(...prices),
        max_price: Math.max(...prices),
      };
    });
    const allPrices = templates.map((t) => t.price);

    res.json({
      generated_at: new Date().toISOString(),
      currency: baseCurrency(),
      site_name: settingsRepo.get("site_name", "Padisite"),
      contact_email: settingsRepo.get("contact_email", null),
      general_discount: generalDiscount(),
      overall: {
        count: templates.length,
        avg_price: allPrices.length
          ? Math.round(allPrices.reduce((n, v) => n + v, 0) / allPrices.length)
          : 0,
        min_price: allPrices.length ? Math.min(...allPrices) : 0,
        max_price: allPrices.length ? Math.max(...allPrices) : 0,
      },
      categories,
      hosting: db
        .prepare(
          "SELECT id, name, description, features, price, period_days FROM hosting_plans WHERE is_active = 1 ORDER BY sort_order, price",
        )
        .all()
        .map((h) => ({ ...h, features: j(h.features) })),
      domains: db
        .prepare(
          "SELECT id, tld, price FROM domain_plans WHERE is_active = 1 ORDER BY sort_order, tld",
        )
        .all(),
    });
  },
  remove(req, res) {
    const t = loadTemplate(req.params.id);
    if (!t) throw notFound("Template not found.");
    const ordered = db
      .prepare(
        `SELECT 1 FROM development_requests dr, json_each(dr.items_json) item
        WHERE json_extract(item.value, '$.templateId') = ? LIMIT 1`,
      )
      .get(t.id);
    t.images.forEach((image) => deleteImage(image.path));
    if (ordered) {
      db.prepare("DELETE FROM template_images WHERE template_id = ?").run(t.id);
      db.prepare("UPDATE templates SET status = 'archived' WHERE id = ?").run(
        t.id,
      );
    } else {
      db.prepare("DELETE FROM templates WHERE id = ?").run(t.id);
    }
    audit({
      actorId: req.user.id,
      action: ordered ? "template.archive" : "template.delete",
      entity: "template",
      entityId: t.id,
      before: { name: t.name },
      ip: req.ip,
    });
    res.json({ ok: true, archived: !!ordered });
  },

  async addImages(req, res) {
    const t = db
      .prepare("SELECT id FROM templates WHERE id = ?")
      .get(req.params.id);
    if (!t) {
      discardUploads(req.files ?? []);
      throw notFound("Template not found.");
    }
    if (!req.files?.length) throw badRequest("Choose at least one image.");
    const kind = req.query.kind === "thumbnail" ? "thumbnail" : "screenshot";
    const added = [];
    try {
      for (const f of req.files) {
        const p = await storeImage(f);
        const next = db
          .prepare(
            "SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM template_images WHERE template_id = ?",
          )
          .get(t.id).n;
        if (kind === "thumbnail") {
          for (const old of db
            .prepare(
              "SELECT id, path FROM template_images WHERE template_id = ? AND kind = 'thumbnail'",
            )
            .all(t.id)) {
            deleteImage(old.path);
            db.prepare("DELETE FROM template_images WHERE id = ?").run(old.id);
          }
        }
        const id = db
          .prepare(
            "INSERT INTO template_images (template_id, path, kind, sort_order) VALUES (?,?,?,?)",
          )
          .run(t.id, p, kind, next).lastInsertRowid;
        added.push({ id, path: p, kind });
        if (kind === "thumbnail") break;
      }
    } catch (error) {
      // All or nothing: a bad file in the batch must not leave the earlier ones stored behind an error response.
      for (const image of added) {
        deleteImage(image.path);
        db.prepare("DELETE FROM template_images WHERE id = ?").run(image.id);
      }
      throw error;
    } finally {
      discardUploads(req.files);
    }
    audit({
      actorId: req.user.id,
      action: "template.images.add",
      entity: "template",
      entityId: t.id,
      after: { count: added.length, kind },
      ip: req.ip,
    });
    res.status(201).json({ images: added });
  },
  deleteImage(req, res) {
    const img = db
      .prepare("SELECT * FROM template_images WHERE id = ?")
      .get(req.params.id);
    if (!img) throw notFound("Image not found.");
    deleteImage(img.path);
    db.prepare("DELETE FROM template_images WHERE id = ?").run(img.id);
    audit({
      actorId: req.user.id,
      action: "template.image.delete",
      entity: "template",
      entityId: img.template_id,
      ip: req.ip,
    });
    res.json({ ok: true });
  },
  setImageKind(req, res) {
    const img = db
      .prepare("SELECT * FROM template_images WHERE id = ?")
      .get(req.params.id);
    if (!img) throw notFound("Image not found.");
    tx(() => {
      if (req.body.kind === "thumbnail")
        db.prepare(
          "UPDATE template_images SET kind = 'screenshot' WHERE template_id = ? AND kind = 'thumbnail'",
        ).run(img.template_id);
      db.prepare("UPDATE template_images SET kind = ? WHERE id = ?").run(
        req.body.kind,
        img.id,
      );
    });
    res.json({ ok: true });
  },
  reorderImages(req, res) {
    const template = db
      .prepare("SELECT id FROM templates WHERE id = ?")
      .get(req.params.id);
    if (!template) throw notFound("Website not found.");
    const currentIds = db
      .prepare(
        "SELECT id FROM template_images WHERE template_id = ? AND kind = 'screenshot' ORDER BY sort_order, id",
      )
      .all(template.id)
      .map((image) => image.id);
    const requestedIds = req.body.imageIds;
    if (
      requestedIds.length !== currentIds.length ||
      requestedIds.some((id) => !currentIds.includes(id))
    )
      throw badRequest("Screenshot order does not match this website.");

    tx(() => {
      const update = db.prepare(
        "UPDATE template_images SET sort_order = ? WHERE template_id = ? AND id = ? AND kind = 'screenshot'",
      );
      requestedIds.forEach((imageId, index) =>
        update.run(index, template.id, imageId),
      );
    });
    audit({
      actorId: req.user.id,
      action: "website.screenshots.reorder",
      entity: "template",
      entityId: template.id,
      ip: req.ip,
    });
    res.json({ ok: true });
  },
};

export const adminCatalogSchemas = {
  list: z.object({
    q: z.string().trim().max(100).optional(),
    status: z.enum(["draft", "published", "archived"]).optional(),
    featured: z.enum(["1"]).optional(),
  }),
  id: z.object({ id: z.coerce.number().int().positive() }),
  adjustPrices: z
    .object({
      amount: z.number().int().min(-100_000_00).max(100_000_00).optional(),
      percent: z.number().min(-99).max(1000).optional(),
      scope: z.enum(["all", "selected"]),
      ids: z.array(z.number().int().positive()).max(500).default([]),
    })
    .superRefine((d, ctx) => {
      const hasAmount = d.amount != null && d.amount !== 0;
      const hasPercent = d.percent != null && d.percent !== 0;
      if (hasAmount === hasPercent)
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [hasPercent ? "percent" : "amount"],
          message: "Enter either an amount or a percentage other than zero.",
        });
    }),
  imageKind: z.object({ kind: z.enum(["thumbnail", "screenshot"]) }),
  imageOrder: z.object({
    imageIds: z
      .array(z.number().int().positive())
      .max(100)
      .refine((ids) => new Set(ids).size === ids.length),
  }),
};
