/**
 * Express application factory: security headers (CSP), webhook mount (before sessions/CSRF),
 * session + CSRF + rate limiting, JSON API, static uploads and the built SPA.
 */
import path from "node:path";
import fs from "node:fs";
import express from "express";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { isProd, clientDistDir as dist } from "./config/env.js";
import { initializeSchema } from "./db/initialize.js";
import { loadSession, csrfProtection } from "./middleware/auth.js";
import { maintenanceGuard } from "./middleware/maintenance.js";
import { apiLimiter } from "./middleware/rateLimit.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";
import routes from "./routes/index.js";
import webhookRoutes from "./routes/webhooks.routes.js";
import { publicDir } from "./services/storage.service.js";
import { trackVisitor } from "./services/visitor.service.js";

export function createApp() {
  initializeSchema();
  const app = express();
  if (isProd) app.set("trust proxy", 1);
  app.disable("x-powered-by");

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "https://embed.tawk.to", "https://*.tawk.to"],
          styleSrc: [
            "'self'",
            "'unsafe-inline'",
            "https://fonts.googleapis.com",
            "https://*.tawk.to",
          ],
          fontSrc: [
            "'self'",
            "https://fonts.gstatic.com",
            "https://*.tawk.to",
            "data:",
          ],
          imgSrc: ["'self'", "data:", "blob:", "https://*.tawk.to"],
          connectSrc: [
            "'self'",
            "https://*.tawk.to",
            "wss://*.tawk.to",
            "https://cdn.jsdelivr.net",
            "https://latest.currency-api.pages.dev",
          ],
          frameSrc: ["'self'", "https://*.tawk.to"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'", "https://checkout.flutterwave.com"],
        },
      },
    }),
  );

  // Payment webhooks: authenticated by provider signature (not cookies), so they sit BEFORE session/CSRF middleware.
  app.use("/api/webhooks", express.json({ limit: "200kb" }), webhookRoutes);

  app.use(
    "/uploads",
    express.static(publicDir, {
      maxAge: "7d",
      index: false,
      dotfiles: "deny",
      setHeaders: (res) => res.setHeader("X-Content-Type-Options", "nosniff"),
    }),
  );
  app.use("/uploads", (req, res) => res.status(404).end()); // never fall through to the SPA for asset paths

  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(
    "/api",
    apiLimiter,
    loadSession,
    maintenanceGuard,
    csrfProtection,
    routes,
  );
  app.use("/api", notFoundHandler);

  // Serve the built SPA in production
  if (isProd && fs.existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: "1h" }));
    app.get("*", loadSession, (req, res) => {
      if (req.accepts("html")) trackVisitor(req, res, req.path);
      res.sendFile(path.join(dist, "index.html"));
    });
  } else {
    app.get("*", (req, res) =>
      res.send(
        "SPA not built. Run `npm run build` to generate the production build.",
      ),
    );
  }

  app.use(errorHandler);
  return app;
}
