import { z } from 'zod';
import { idSchema, timestampSchema } from './common.ts';

/**
 * Broad age bands. A child profile stores a band, never a birth date (PRODUCT-SPECIFICATION
 * FR-02). Placeholder values pending owner confirmation; the database check constraint mirrors
 * this list.
 */
export const AGE_BANDS = ['4-5', '6-8'] as const;
export const ageBandSchema = z.enum(AGE_BANDS);
export type AgeBand = z.infer<typeof ageBandSchema>;

export const NICKNAME_MAX_LENGTH = 30;

/**
 * A short display name chosen by the parent. Trimmed, single line, no control characters.
 * Parents are told not to use a full name; the length limit discourages it.
 */
export const nicknameSchema = z
  .string()
  .trim()
  .min(1)
  .max(NICKNAME_MAX_LENGTH)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u, 'Nickname contains unsupported characters.');

/**
 * The only preferences stored for a child. Strict so the JSONB column cannot become a place to
 * collect extra child data.
 */
export const childPreferencesSchema = z
  .object({
    reducedMotion: z.boolean().optional(),
    voiceEnabled: z.boolean().optional(),
  })
  .strict();
export type ChildPreferences = z.infer<typeof childPreferencesSchema>;

export const createChildProfileRequestSchema = z
  .object({
    nickname: nicknameSchema,
    ageBand: ageBandSchema,
    preferences: childPreferencesSchema.default({}),
  })
  .strict();
export type CreateChildProfileRequest = z.infer<typeof createChildProfileRequestSchema>;

export const updateChildProfileRequestSchema = z
  .object({
    nickname: nicknameSchema.optional(),
    ageBand: ageBandSchema.optional(),
    preferences: childPreferencesSchema.optional(),
  })
  .strict()
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    error: 'At least one field must be provided.',
  });
export type UpdateChildProfileRequest = z.infer<typeof updateChildProfileRequestSchema>;

export const childProfileResponseSchema = z
  .object({
    id: idSchema,
    nickname: nicknameSchema,
    ageBand: ageBandSchema,
    preferences: childPreferencesSchema,
    createdAt: timestampSchema,
    updatedAt: timestampSchema,
  })
  .strict();
export type ChildProfileResponse = z.infer<typeof childProfileResponseSchema>;

export const childHistorySchema = z
  .object({
    items: z.array(
      z
        .object({ id: idSchema, title: z.string().min(1).max(120), completedAt: timestampSchema })
        .strict(),
    ),
  })
  .strict();
