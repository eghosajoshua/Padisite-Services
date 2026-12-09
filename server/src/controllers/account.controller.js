/**
 * Customer self-service endpoints: update profile, request an email change, change password.
 */
import { usersRepo, toPublicUser } from '../repositories/users.repo.js';
import { authService } from '../services/auth.service.js';

export const accountController = {
  updateProfile(req, res) {
    usersRepo.updateProfile(req.user.id, req.body);
    res.json({ user: toPublicUser(usersRepo.findById(req.user.id)) });
  },
  async changeEmail(req, res) {
    await authService.requestEmailChange(req.user, req.body.newEmail, req.body.currentPassword);
    res.status(202).json({ ok: true });
  },
  async changePassword(req, res) {
    await authService.changePassword(req.user, req.session.id, req.body.currentPassword, req.body.newPassword);
    res.json({ ok: true });
  },
};
