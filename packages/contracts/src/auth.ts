import { z } from 'zod';
import { idSchema, timestampSchema } from './common.ts';

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

/** Trimmed and lower-cased so the same address always maps to one account. */
export const emailSchema = z.string().trim().toLowerCase().max(254).pipe(z.email());

/** Length limits only (ADR 0005). Never trimmed: spaces are part of the password. */
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

export const registerRequestSchema = z
  .object({ email: emailSchema, password: passwordSchema })
  .strict();
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

/**
 * Login accepts any non-empty password up to the maximum, so a password set under an older
 * minimum still works and the response never hints at the policy.
 */
export const loginRequestSchema = z
  .object({ email: emailSchema, password: z.string().min(1).max(PASSWORD_MAX_LENGTH) })
  .strict();
export type LoginRequest = z.infer<typeof loginRequestSchema>;

export const changePasswordRequestSchema = z
  .object({
    currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH),
    newPassword: passwordSchema,
  })
  .strict();
export type ChangePasswordRequest = z.infer<typeof changePasswordRequestSchema>;

/** Deleting the account needs the current password, even with a valid session. */
export const deleteAccountRequestSchema = z
  .object({ currentPassword: z.string().min(1).max(PASSWORD_MAX_LENGTH) })
  .strict();
export type DeleteAccountRequest = z.infer<typeof deleteAccountRequestSchema>;

/** The signed-in parent. Never includes the password hash or session token. */
export const currentUserResponseSchema = z
  .object({
    id: idSchema,
    email: z.string(),
    createdAt: timestampSchema,
  })
  .strict();
export type CurrentUserResponse = z.infer<typeof currentUserResponseSchema>;

/** Error codes the API returns. Clients branch on these, never on messages. */
export const API_ERROR_CODES = [
  'bad_request',
  'unauthenticated',
  'invalid_credentials',
  'email_taken',
  'limit_reached',
  'forbidden_origin',
  'not_found',
  'rate_limited',
  'unsupported_media_type',
  'adventure_unavailable',
  'session_conflict',
  'session_paused',
  'session_ended',
  'invalid_command',
  'idempotency_key_reused',
  'internal_error',
] as const;
export type ApiErrorCode = (typeof API_ERROR_CODES)[number];
