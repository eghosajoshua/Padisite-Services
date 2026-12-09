/**
 * Webhook routes, mounted before session and CSRF middleware.
 */
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { asyncHandler } from "../utils/errors.js";
import { webhooksController as w } from "../controllers/webhooks.controller.js";

const r = Router();
r.use(
  rateLimit({
    windowMs: 60_000,
    limit: 600,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    skip: () => process.env.NODE_ENV === "test",
  }),
);
r.post("/flutterwave", asyncHandler(w.flutterwave));
export default r;
