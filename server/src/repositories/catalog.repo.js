/**
 * Catalog queries: published websites search/sort with discount-aware pricing.
 */
import { db } from "../db/connection.js";
import {
  developmentPrice,
  generalDiscount,
} from "../services/pricing.service.js";

const esc = (s) => `%${String(s).replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
const discountedPriceExpression = (price, type, value) =>
  `CASE WHEN ${type} = 'fixed' THEN MAX(MIN(${price}, 99), ${price} - MAX(0, COALESCE(${value}, 0))) ELSE MAX(MIN(${price}, 99), CAST(${price} * (100 - MIN(100, MAX(0, COALESCE(${value}, 0)))) / 100 AS INTEGER)) END`;
const priceExpression = (alias, general) => {
  const price = `${alias}.hosted_setup_price`;
  const globalPrice = discountedPriceExpression(
    price,
    `'${general.type}'`,
    general.value,
  );
  const individualPrice = `CASE WHEN ${alias}.discount_type = 'fixed' THEN ${discountedPriceExpression(price, "'fixed'", `${alias}.discount_amount`)} ELSE ${discountedPriceExpression(price, "'percent'", `${alias}.discount_percent`)} END`;
  return `CASE WHEN ${alias}.discount_type IS NULL THEN ${globalPrice} ELSE ${individualPrice} END`;
};
const BUYABLE = "t.hosted_setup_price > 0";
const THUMB = `COALESCE(
  (SELECT path FROM template_images i WHERE i.template_id = t.id AND i.kind = 'thumbnail' ORDER BY sort_order, id LIMIT 1),
  (SELECT path FROM template_images i WHERE i.template_id = t.id ORDER BY sort_order, id LIMIT 1))`;

const parseJson = (s) => {
  try {
    return JSON.parse(s);
  } catch {
    return [];
  }
};

export const catalogRepo = {
  listCategories: () =>
    db
      .prepare(
        `
    SELECT c.id, c.name, c.slug, c.description, c.image_path,
      (SELECT COUNT(*) FROM templates t WHERE t.category_id = c.id AND t.status = 'published' AND ${BUYABLE}) AS template_count
    FROM categories c WHERE c.is_active = 1 ORDER BY c.sort_order, c.name, c.id`,
      )
      .all(),

  listPublicTemplates({
    q,
    category,
    minPrice,
    maxPrice,
    sort = "newest",
    randomSeed = 0,
    page = 1,
    limit = 12,
  }) {
    const globalDiscount = generalDiscount();
    const publicPrice = priceExpression("t", globalDiscount);
    const where = [
      `t.status = 'published'`,
      `(c.id IS NULL OR c.is_active = 1)`,
      BUYABLE,
    ];
    const params = [];
    if (q) {
      where.push(
        `(t.name LIKE ? ESCAPE '\\' OR t.description LIKE ? ESCAPE '\\')`,
      );
      params.push(esc(q), esc(q));
    }
    if (category) {
      where.push("c.slug = ?");
      params.push(category);
    }
    if (minPrice != null) {
      where.push(`${publicPrice} >= ?`);
      params.push(minPrice);
    }
    if (maxPrice != null) {
      where.push(`${publicPrice} <= ?`);
      params.push(maxPrice);
    }
    const from = `FROM templates t LEFT JOIN categories c ON c.id = t.category_id WHERE ${where.join(" AND ")}`;
    const order =
      {
        // Featured websites always lead, then the chosen order breaks ties. Explicit price sorts stay strictly by price.
        random: "t.is_featured DESC, ((t.id * 1103515245 + ?) % 2147483647)",
        newest: "t.is_featured DESC, t.created_at DESC, t.id DESC",
        price_asc: `${publicPrice} ASC, t.id DESC`,
        price_desc: `${publicPrice} DESC, t.id DESC`,
        popular: "t.is_featured DESC, t.sales_count DESC, t.is_popular DESC, t.id DESC",
      }[sort] ?? "t.is_featured DESC, t.created_at DESC";
    const total = db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...params).n;
    const rows = db
      .prepare(
        `SELECT t.id, t.name, t.slug, t.is_featured, t.is_popular, t.sales_count, t.created_at,
        c.name AS category_name, c.slug AS category_slug,
        t.hosted_setup_price, t.discount_type, t.discount_percent, t.discount_amount,
        ${THUMB} AS thumbnail
      ${from} ORDER BY ${order} LIMIT ? OFFSET ?`,
      )
      .all(
        ...params,
        ...(sort === "random" ? [randomSeed] : []),
        limit,
        (page - 1) * limit,
      );
    return {
      total,
      page,
      limit,
      items: rows.map((r) => {
        const development = developmentPrice(r.hosted_setup_price, {
          type: r.discount_type,
          percent: r.discount_percent,
          amount: r.discount_amount,
        });
        return {
          ...r,
          development_original_price: development.originalPrice,
          development_price: development.price,
          development_discount_type: development.discountType,
          development_discount_value: development.discountValue,
          development_discount_percent: development.discountPercent,
          display_name: r.name,
          is_featured: !!r.is_featured,
          is_popular: !!r.is_popular,
        };
      }),
    };
  },

  /** Public detail by slug. Never exposes file ids or storage paths. */
  getPublicTemplate(slug) {
    const t = db
      .prepare(
        `SELECT t.*, c.name AS category_name, c.slug AS category_slug, c.is_active AS category_active
      FROM templates t LEFT JOIN categories c ON c.id = t.category_id WHERE t.slug = ? AND t.status = 'published' AND ${BUYABLE}`,
      )
      .get(slug);
    if (!t || (t.category_id && !t.category_active)) return null;
    const development = developmentPrice(t.hosted_setup_price, {
      type: t.discount_type,
      percent: t.discount_percent,
      amount: t.discount_amount,
    });
    return {
      id: t.id,
      name: t.name,
      display_name: t.name,
      slug: t.slug,
      description: t.description,
      demo_url: t.demo_url,
      hosted_setup_price: development.price,
      whats_included: parseJson(t.whats_included),
      is_featured: !!t.is_featured,
      is_popular: !!t.is_popular,
      development_price: development.price,
      development_original_price: development.originalPrice,
      development_discount_percent: development.discountPercent,
      development_discount_type: development.discountType,
      development_discount_value: development.discountValue,
      category_name: t.category_name,
      category_slug: t.category_slug,
      images: db
        .prepare(
          "SELECT id, path, kind FROM template_images WHERE template_id = ? ORDER BY kind = 'thumbnail' DESC, sort_order, id",
        )
        .all(t.id),
      services: [],
      hosting_plans: db
        .prepare(
          `SELECT id, name, price FROM hosting_plans
        WHERE is_active = 1 ORDER BY sort_order, price`,
        )
        .all(),
      related: db
        .prepare(
          `SELECT t2.id, t2.name, t2.slug, c2.slug AS category_slug,
          t2.hosted_setup_price, t2.discount_type, t2.discount_percent, t2.discount_amount,
          ${THUMB.replace(/\bt\./g, "t2.")} AS thumbnail
        FROM templates t2 LEFT JOIN categories c2 ON c2.id = t2.category_id
        WHERE t2.status = 'published' AND t2.id != ? AND t2.category_id IS ? AND ${BUYABLE.replace(/\bt\./g, "t2.")}
        ORDER BY t2.sales_count DESC, t2.id DESC LIMIT 4`,
        )
        .all(t.id, t.category_id)
        .map((related) => {
          const relatedPrice = developmentPrice(related.hosted_setup_price, {
            type: related.discount_type,
            percent: related.discount_percent,
            amount: related.discount_amount,
          });
          return {
            ...related,
            development_original_price: relatedPrice.originalPrice,
            development_price: relatedPrice.price,
            development_discount_type: relatedPrice.discountType,
            development_discount_value: relatedPrice.discountValue,
            development_discount_percent: relatedPrice.discountPercent,
          };
        }),
    };
  },
};
