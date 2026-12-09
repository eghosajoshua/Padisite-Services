/**
 * Public marketplace endpoints: website listing, detail, categories, hosting and domain plans.
 */
import { z } from "zod";
import { db } from "../db/connection.js";
import { catalogRepo } from "../repositories/catalog.repo.js";
import { notFound } from "../utils/errors.js";

export const catalogSchemas = {
  list: z.object({
    q: z.string().trim().max(100).optional(),
    category: z.string().trim().max(100).optional(),
    minPrice: z.coerce.number().int().min(0).optional(),
    maxPrice: z.coerce.number().int().min(0).optional(),
    sort: z
      .enum(["random", "newest", "price_asc", "price_desc", "popular"])
      .default("random"),
    randomSeed: z.coerce.number().int().min(0).max(2147483647).default(0),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(48).default(12),
  }),
  slug: z.object({ slug: z.string().min(1).max(120) }),
};

export const catalogController = {
  categories: (req, res) =>
    res.json({ categories: catalogRepo.listCategories() }),
  hostingPlans: (req, res) =>
    res.json({
      items: db
        .prepare(
          "SELECT id, name, price FROM hosting_plans WHERE is_active = 1 ORDER BY sort_order, price",
        )
        .all(),
    }),
  domainPlans: (req, res) =>
    res.json({
      items: db
        .prepare(
          "SELECT id, tld, price FROM domain_plans WHERE is_active = 1 ORDER BY sort_order, tld",
        )
        .all(),
    }),
  list: (req, res) => res.json(catalogRepo.listPublicTemplates(req.query)),
  detail(req, res) {
    const t = catalogRepo.getPublicTemplate(req.params.slug);
    if (!t) throw notFound("Template not found.");
    res.json({ template: t });
  },
};
