/**
 * server/src/validators/authValidators.js
 * Request schemas for auth and account endpoints (SRS NFR-SEC-05, FR-AUTH-01/02).
 */

const { z } = require('zod');
const { isCommonPassword } = require('../utils/commonPasswords');

const MAX_BCRYPT_BYTES = 72; // bcrypt ignores anything after 72 bytes

const email = z.preprocess(
  (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value),
  z.email('Enter a valid email address.').max(254, 'Email is too long.')
);

const newPassword = z
  .string('Password is required.')
  .min(8, 'Password must be at least 8 characters.')
  .refine((value) => Buffer.byteLength(value, 'utf8') <= MAX_BCRYPT_BYTES, {
    message: `Password must be at most ${MAX_BCRYPT_BYTES} bytes long.`,
  })
  .refine((value) => !isCommonPassword(value), {
    message: 'This password is too common. Choose something harder to guess.',
  });

const displayName = z.preprocess(
  (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
  z.string().trim().max(80, 'Name must be at most 80 characters.').optional()
);

const registerSchema = z.object({ email, password: newPassword, name: displayName });

const loginSchema = z.object({
  email,
  password: z.string('Password is required.').min(1, 'Password is required.').max(1024),
});

const deleteAccountSchema = z.object({ confirmEmail: email });

/** FR-AUTH-13 (display name) and the appearance preference (OC-UXD-001 §7.9). */
const updateAccountSchema = z
  .object({
    name: z.preprocess(
      (value) => (typeof value === 'string' && value.trim() === '' ? null : value),
      z.string().trim().max(80, 'Name must be at most 80 characters.').nullable().optional()
    ),
    themePreference: z.enum(['system', 'light', 'dark']).optional(),
  })
  .strict()
  .refine((body) => Object.keys(body).length > 0, { message: 'Nothing to update.' });

/** FR-AUTH-13. A Google-only account sets its first password without a current one. */
const changePasswordSchema = z
  .object({
    currentPassword: z.string().max(1024).optional(),
    newPassword,
  })
  .strict()
  .refine((body) => body.currentPassword !== body.newPassword, {
    message: 'Choose a password different from your current one.',
    path: ['newPassword'],
  });

module.exports = {
  registerSchema,
  loginSchema,
  deleteAccountSchema,
  updateAccountSchema,
  changePasswordSchema,
};
