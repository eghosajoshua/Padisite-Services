/**
 * Process entry point: boots Express, starts the background jobs and handles
 * graceful shutdown. Run with `npm start` (see DEPLOYMENT.md).
 */
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { startJobs } from "./jobs/index.js";
import { sessionsRepo } from "./repositories/sessions.repo.js";
import { db } from "./db/connection.js";

const app = createApp();
// Behind Passenger (cPanel) PORT can be a socket path; locally it is a number.
const port = /^\d+$/.test(env.PORT) ? Number(env.PORT) : env.PORT;
const server = app.listen(port, () =>
  console.log(`Padisite listening on ${port} (${env.NODE_ENV})`),
);

startJobs();
// housekeeping: purge expired sessions hourly
setInterval(() => sessionsRepo.purgeExpired(), 3_600_000).unref();

/**
 * Stop accepting connections, let in-flight requests finish, then flush and
 * close SQLite so the WAL file is checkpointed. A hard timeout guarantees the
 * process can never hang on an open keep-alive socket during a deploy.
 */
let shuttingDown = false;
function shutdown(signal) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[shutdown] ${signal} received, closing...`);
  const force = setTimeout(() => {
    console.error("[shutdown] forced exit after timeout");
    process.exit(1);
  }, 10_000);
  force.unref();
  server.close(() => {
    try {
      db.close();
    } catch (error) {
      console.error("[shutdown] database close failed", error);
    }
    process.exit(0);
  });
  server.closeIdleConnections?.();
}
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => shutdown(sig));

// A rejected promise nobody awaited (e.g. a fire-and-forget email) must be logged, never silently lost.
process.on("unhandledRejection", (reason) =>
  console.error("[unhandledRejection]", reason),
);
process.on("uncaughtException", (error) => {
  console.error("[uncaughtException]", error);
  shutdown("uncaughtException");
});
