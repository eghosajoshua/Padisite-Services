/**
 * zod schemas for checkout, payment and order-access requests.
 */
import { z } from "zod";
import { email } from "./auth.validators.js";

const websiteCartItemSchema = z.object({
  templateId: z.number().int().positive(),
  hostingPlanId: z.number().int().positive().nullable().default(null),
  domainPlanId: z.number().int().positive().nullable().default(null),
  ownDomain: z.boolean().default(false),
  instructions: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => v || null),
});

const domainCartItemSchema = z.object({
  domainPlanId: z.number().int().positive(),
});

const hostingCartItemSchema = z.object({
  hostingPlanId: z.number().int().positive(),
});

export const cartItemSchema = z.union([
  websiteCartItemSchema,
  domainCartItemSchema,
  hostingCartItemSchema,
]);

export const quoteSchema = z.object({
  items: z.array(cartItemSchema).min(1, "Your cart is empty.").max(20),
  couponCode: z
    .string()
    .trim()
    .max(40)
    .nullish()
    .transform((v) => v || null),
  email: email.optional(),
  provider: z.enum(["flutterwave", "manual_crypto"]).optional(),
  paymentType: z.enum(["deposit", "full"]).optional(),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
});

export const payBase = quoteSchema.extend({
  email,
  phone: z
    .string()
    .trim()
    .max(30)
    .regex(/^[0-9+()\-\s]*$/, "Enter a valid phone number.")
    .nullish()
    .transform((v) => v || null),
  provider: z.enum(["flutterwave", "manual_crypto"]),
  paymentType: z.enum(["deposit", "full"]).default("full"),
  countryCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{2}$/)
    .optional(),
  fxQuoteToken: z.string().min(20).max(2048).optional(),
  payCurrency: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]{2,15}$/)
    .optional(),
  payNetwork: z.string().trim().max(80).optional(),
});

export const tokenQuery = z.object({
  token: z.string().min(20).max(200),
  stage: z.enum(["deposit", "final"]).optional(),
});
export const cryptoSubmittedSchema = z.object({
  token: z.string().min(20).max(200),
});
export const cryptoRetrySchema = cryptoSubmittedSchema.extend({
  paymentId: z.number().int().positive().optional(),
  stage: z.enum(["deposit", "final"]).optional(),
});
export const cryptoStartSchema = cryptoSubmittedSchema.extend({
  stage: z.enum(["deposit", "final"]).optional(),
  payCurrency: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]{2,15}$/),
  payNetwork: z.string().trim().max(80),
});
export const accessEmail = z.object({ email });
