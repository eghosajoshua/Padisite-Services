/**
 * Rate limiters for the API, auth, email, checkout and visitor endpoints.
 */
import rateLimit from "express-rate-limit";
import { env } from "../config/env.js";

const make = (windowMs, limit, message) =>
  rateLimit({
    windowMs,
    limit,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => env.NODE_ENV === "test" && !process.env.TEST_RATE_LIMIT,
    handler: (req, res) =>
      res.status(429).json({ error: { code: "RATE_LIMITED", message } }),
  });

export const apiLimiter = make(
  60_000,
  300,
  "Too many requests. Please slow down.",
);
export const visitorLimiter = make(
  15 * 60_000,
  60,
  "Too many visitor alerts. Please try again later.",
);
export const authLimiter = make(
  15 * 60_000,
  20,
  "Too many attempts. Try again in a few minutes.",
);
export const emailLimiter = make(
  60 * 60_000,
  6,
  "Too many email requests. Try again later.",
);
export const rateLimitCheckout = make(
  10 * 60_000,
  30,
  "Too many checkout attempts. Please wait a few minutes.",
);
