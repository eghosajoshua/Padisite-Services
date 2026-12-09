/**
 * Session loading, role guards and CSRF defence (Origin check + per-session token).
 */
import { env, isProd } from "../config/env.js";
import { authService } from "../services/auth.service.js";
import { safeEqual } from "../utils/crypto.js";
import { unauthorized, forbidden, AppError } from "../utils/errors.js";

export const SESSION_COOKIE = "pp_session";

export const cookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax",
  secure: isProd,
  path: "/",
  maxAge: env.SESSION_TTL_DAYS * 86_400_000,
});

/** Attaches req.user / req.session when a valid session cookie is present. Never rejects. */
export function loadSession(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  if (token) {
    const row = authService.resolveSession(token);
    if (row && row.status === "active") {
      req.sessionToken = token;
      req.session = { id: row.session_id, csrfToken: row.csrf_token };
      req.user = row;
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(unauthorized());
  next();
}
/** Guards carry their policy as data so tests can read it from the router (see test/authorization.test.js). */
requireAuth.guard = { roles: null };

/** Role-based access. Roles are checked server-side on every request. */
export const requireRole = (...roles) => {
  const guard = (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
  guard.guard = { roles };
  return guard;
};

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const appUrl = new URL(env.APP_URL);
const wwwUrl = new URL(appUrl);
wwwUrl.hostname = appUrl.hostname.startsWith("www.")
  ? appUrl.hostname.slice(4)
  : `www.${appUrl.hostname}`;
const allowedOrigins = new Set([appUrl.origin, wwwUrl.origin]);

/**
 * CSRF defence for cookie auth, two layers:
 *  1. Origin/Referer must match APP_URL when present on any state-changing request.
 *  2. Signed-in sessions must also send the per-session X-CSRF-Token header.
 * Webhook routes are mounted before this middleware (they authenticate by signature instead).
 */
export function csrfProtection(req, res, next) {
  if (SAFE.has(req.method)) return next();
  // A malformed Referer header must be rejected cleanly, not crash the request with a 500.
  let origin = req.get("origin") || null;
  if (!origin && req.get("referer")) {
    try {
      origin = new URL(req.get("referer")).origin;
    } catch {
      return next(new AppError(403, "BAD_ORIGIN", "Request origin not allowed."));
    }
  }
  if (origin && !allowedOrigins.has(origin))
    return next(new AppError(403, "BAD_ORIGIN", "Request origin not allowed."));
  if (req.session) {
    const sent = req.get("x-csrf-token");
    if (!sent || !safeEqual(sent, req.session.csrfToken))
      return next(
        new AppError(
          403,
          "BAD_CSRF",
          "Security token missing or invalid. Refresh the page and try again.",
        ),
      );
  }
  next();
}
