/**
 * Admin dashboard statistics and staff management helpers + their validation schemas.
 */
import { z } from "zod";
import { usersRepo, toPublicUser } from "../repositories/users.repo.js";
import { authService } from "../services/auth.service.js";
import { audit } from "../services/audit.service.js";
import { AppError, badRequest, notFound } from "../utils/errors.js";
import { db, tx } from "../db/connection.js";
import { sessionsRepo } from "../repositories/sessions.repo.js";
import { nowIso } from "../utils/time.js";

/** The main admin is the oldest admin account (the one created first / seeded). Only they can manage other admins. */
export const mainAdminId = () =>
  db
    .prepare(
      "SELECT id FROM users WHERE role = 'admin' ORDER BY id ASC LIMIT 1",
    )
    .get()?.id ?? null;

export const adminController = {
  ping: (req, res) => res.json({ ok: true, role: req.user.role }),

  listUsers(req, res) {
    const { limit, offset } = req.query;
    res.json({ users: usersRepo.list({ limit, offset }).map(toPublicUser) });
  },

  setUserStatus(req, res) {
    const target = usersRepo.findById(req.params.id);
    if (!target) throw notFound("User not found.");
    if (target.id === req.user.id)
      throw badRequest("You cannot change your own status.");
    if (target.role === "admin" && req.user.role !== "admin")
      throw badRequest("Only admins can change an admin.");
    const suspended = req.body.status === "suspended";
    authService.setSuspended(target.id, suspended);
    audit({
      actorId: req.user.id,
      action: suspended ? "user.suspend" : "user.reinstate",
      entity: "user",
      entityId: target.id,
      before: { status: target.status },
      after: { status: req.body.status },
      reason: req.body.reason,
      ip: req.ip,
    });
    res.json({ user: toPublicUser(usersRepo.findById(target.id)) });
  },

  /**
   * Removes someone from the team. If they were a customer first (they were upgraded from an existing account,
   * or they have development requests, subscriptions, or reviews of their own) they stay a customer; otherwise the
   * team-only account is deleted.
   */
  deleteStaff(req, res) {
    const target = usersRepo.findById(req.params.id);
    if (!target) throw notFound("Team member not found.");
    if (!["staff", "admin"].includes(target.role))
      throw badRequest("Only team accounts can be removed here.");
    if (target.id === req.user.id)
      throw badRequest("You cannot remove your own account.");
    if (target.role === "admin") {
      const main = mainAdminId();
      if (target.id === main)
        throw badRequest("The main admin cannot be removed.");
      if (req.user.id !== main)
        throw new AppError(
          403,
          "MAIN_ADMIN_ONLY",
          "Only the main admin can remove another admin.",
        );
    }

    const n = (sql, ...p) => db.prepare(sql).get(...p).n;
    const wasCustomer =
      n(
        `SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'staff.promote' AND entity = 'user' AND entity_id = ?
           AND json_extract(before_json, '$.role') = 'customer'`,
        String(target.id),
      ) > 0 ||
      n(
        "SELECT COUNT(*) AS n FROM development_requests WHERE source != 'invoice' AND (user_id = ? OR email = ?)",
        target.id,
        target.email,
      ) > 0 ||
      n(
        "SELECT COUNT(*) AS n FROM hosting_subscriptions WHERE user_id = ?",
        target.id,
      ) > 0 ||
      n(
        "SELECT COUNT(*) AS n FROM domain_subscriptions WHERE user_id = ?",
        target.id,
      ) > 0 ||
      n("SELECT COUNT(*) AS n FROM reviews WHERE user_id = ?", target.id) > 0;

    tx(() => {
      if (wasCustomer) {
        db.prepare(
          "UPDATE users SET role = 'customer', updated_at = ? WHERE id = ?",
        ).run(nowIso(), target.id);
        // Their open admin sessions would still be fine, but signing out makes the role change take effect cleanly.
        sessionsRepo.deleteAllForUser(target.id);
      } else {
        const result = usersRepo.delete(target.id);
        if (!result.changes) throw notFound("Team member not found.");
      }
      audit({
        actorId: req.user.id,
        action: wasCustomer ? "staff.demote" : "staff.delete",
        entity: "user",
        entityId: target.id,
        before: {
          email: target.email,
          role: target.role,
          status: target.status,
        },
        after: wasCustomer ? { role: "customer" } : { deleted: true },
        ip: req.ip,
      });
    });
    res.json({ ok: true, demoted: wasCustomer });
  },

  /** Changes a team member's role. Promoting staff to admin: any admin. Changing an admin's role: main admin only. */
  setStaffRole(req, res) {
    const target = usersRepo.findById(req.params.id);
    if (!target || !["staff", "admin"].includes(target.role))
      throw notFound("Team member not found.");
    const { role } = req.body;
    if (target.id === req.user.id)
      throw badRequest("You cannot change your own role.");
    if (target.role === role) throw badRequest(`They are already ${role}.`);
    const main = mainAdminId();
    if (target.id === main)
      throw badRequest("The main admin's role cannot be changed.");
    if (target.role === "admin" && req.user.id !== main)
      throw new AppError(
        403,
        "MAIN_ADMIN_ONLY",
        "Only the main admin can change another admin's role.",
      );
    tx(() => {
      db.prepare("UPDATE users SET role = ?, updated_at = ? WHERE id = ?").run(
        role,
        nowIso(),
        target.id,
      );
      // Sign them out so the new permissions apply cleanly on next login.
      if (role === "staff") sessionsRepo.deleteAllForUser(target.id);
      audit({
        actorId: req.user.id,
        action: "staff.role_change",
        entity: "user",
        entityId: target.id,
        before: { role: target.role },
        after: { role },
        ip: req.ip,
      });
    });
    res.json({ ok: true, role });
  },
};

export const adminSchemas = {
  roleBody: z.object({ role: z.enum(["admin", "staff"]) }),
  listQuery: z.object({
    limit: z.coerce.number().int().min(1).max(100).default(50),
    offset: z.coerce.number().int().min(0).default(0),
  }),
  idParam: z.object({ id: z.coerce.number().int().positive() }),
  statusBody: z.object({
    status: z.enum(["active", "suspended"]),
    reason: z.string().trim().max(500).optional(),
  }),
};
