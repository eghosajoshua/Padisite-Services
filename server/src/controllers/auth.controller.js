/**
 * Auth endpoints glue (register/login/logout/me) delegating to auth.service.
 */
import { authService } from '../services/auth.service.js';
import { toPublicUser } from '../repositories/users.repo.js';
import { SESSION_COOKIE, cookieOptions } from '../middleware/auth.js';

const GENERIC = { ok: true, message: 'If that email can be used, we have sent you a message with next steps.' };

export const authController = {
  async register(req, res) {
    await authService.register(req.body);
    res.status(202).json(GENERIC);
  },
  async login(req, res) {
    const { token, csrfToken, user } = await authService.login({
      ...req.body, ip: req.ip, userAgent: req.get('user-agent')?.slice(0, 300),
    });
    res.cookie(SESSION_COOKIE, token, cookieOptions());
    res.json({ user: toPublicUser(user), csrfToken });
  },
  logout(req, res) {
    if (req.sessionToken) authService.logout(req.sessionToken);
    res.clearCookie(SESSION_COOKIE, { ...cookieOptions(), maxAge: undefined });
    res.json({ ok: true });
  },
  me(req, res) {
    if (!req.user) return res.json({ user: null, csrfToken: null });
    res.json({ user: toPublicUser(req.user), csrfToken: req.session.csrfToken });
  },
  verifyEmail(req, res) { const changed = authService.verifyEmail(req.body.token); res.json({ ok: true, emailChanged: !!changed }); },
  async resendVerification(req, res) { await authService.resendVerification(req.body.email); res.status(202).json(GENERIC); },
  async forgotPassword(req, res) { await authService.requestPasswordReset(req.body.email); res.status(202).json(GENERIC); },
  async resetPassword(req, res) { await authService.resetPassword(req.body.token, req.body.password); res.json({ ok: true }); },
};
