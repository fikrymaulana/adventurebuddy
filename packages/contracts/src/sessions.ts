import { z } from 'zod';
import { idSchema, timestampSchema } from './common.ts';

export const SESSION_STATUSES = ['active', 'paused', 'completed', 'abandoned', 'expired'] as const;
export const sessionStatusSchema = z.enum(SESSION_STATUSES);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

/**
 * Session metadata safe to return to the client. Strict: the server-only fields
 * (`currentNodeKey`, `state`, `contentVersion`) must never appear here. The current interaction
 * is returned separately, as its own DTO, in Phase 5.
 */
export const sessionSummarySchema = z
  .object({
    id: idSchema,
    childProfileId: idSchema,
    adventureId: idSchema,
    status: sessionStatusSchema,
    sessionVersion: z.number().int().min(1),
    startedAt: timestampSchema,
    lastActivityAt: timestampSchema,
    completedAt: timestampSchema.nullable(),
    expiresAt: timestampSchema,
  })
  .strict();
export type SessionSummary = z.infer<typeof sessionSummarySchema>;
