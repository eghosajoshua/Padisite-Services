/**
 * Visitor tracking endpoint used by the public site analytics alerts.
 */
import { z } from "zod";
import { trackVisitor } from "../services/visitor.service.js";

export const visitorTrackSchema = z
  .object({
    pagePath: z
      .string()
      .trim()
      .max(200)
      .regex(/^\/[^\r\n?#]*$/),
  })
  .strict();

export const visitorController = {
  track(req, res) {
    const result = trackVisitor(req, res, req.body.pagePath);
    if (!result.enabled) return res.status(204).end();
    return res.status(result.firstVisit ? 202 : 200).json(result);
  },
};
