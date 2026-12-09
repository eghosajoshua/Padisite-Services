/**
 * zod schemas for auth requests.
 */
import { z } from "zod";

export const email = z.string().trim().toLowerCase().email().max(254);
// bcrypt only reads the first 72 bytes, so a longer password would silently match any password that
// shares its first 72 bytes. Refuse it instead. (Login keeps the 128 cap so older accounts still work.)
export const password = z
  .string()
  .min(8, "Use at least 8 characters.")
  .max(128)
  .refine((value) => Buffer.byteLength(value, "utf8") <= 72, {
    message: "That password is too long. Use at most 72 bytes (about 72 characters).",
  });
const phone = z
  .string()
  .trim()
  .max(30)
  .regex(/^[0-9+()\-\s]*$/, "Enter a valid phone number.");

export const registerSchema = z.object({
  email,
  password,
  name: z.string().trim().min(1).max(100),
  phone: phone.optional(),
});
export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(128),
});
export const emailOnlySchema = z.object({ email });
export const tokenSchema = z.object({ token: z.string().min(20).max(200) });
export const resetSchema = z.object({
  token: z.string().min(20).max(200),
  password,
});
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: password,
});
export const profileSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  phone: phone.optional(),
});
export const changeEmailSchema = z.object({
  newEmail: email,
  currentPassword: z.string().max(128).optional(),
});
