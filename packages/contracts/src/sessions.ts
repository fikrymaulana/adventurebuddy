import { adventureSummarySchema } from './adventures.ts';
import { z } from 'zod';
import { idSchema, timestampSchema } from './common.ts';
import { apiErrorResponseSchema } from './errors.ts';
import { adventureStepSchema } from './interactions.ts';

export const SESSION_STATUSES = ['active', 'paused', 'completed', 'abandoned', 'expired'] as const;
export const sessionStatusSchema = z.enum(SESSION_STATUSES);
export type SessionStatus = z.infer<typeof sessionStatusSchema>;

/**
 * Session metadata safe to return to the client. Strict: the server-only fields
 * (`currentNodeKey`, `state`, `contentVersion`) must never appear here. The current interaction
 * is returned alongside it in a session view.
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

/** Start, or resume, an adventure for one child. */
export const startSessionRequestSchema = z
  .object({ childProfileId: idSchema, adventureId: idSchema })
  .strict();
export type StartSessionRequest = z.infer<typeof startSessionRequestSchema>;

/**
 * What the player receives: session metadata and the current step only, never the graph.
 * `step` is null once a session is abandoned or expired; a completed session keeps its
 * completion step.
 */
export const sessionViewSchema = z
  .object({ session: sessionSummarySchema, step: adventureStepSchema.nullable() })
  .strict();
export type SessionView = z.infer<typeof sessionViewSchema>;

/**
 * 409 `session_conflict`: the command was based on an old version. The current view is
 * included so the player can recover without another request.
 */
export const sessionConflictResponseSchema = apiErrorResponseSchema
  .extend({ current: sessionViewSchema })
  .strict();
export type SessionConflictResponse = z.infer<typeof sessionConflictResponseSchema>;

/** Guest sessions use a temporary opaque player ID, never a stored child profile. */
export const guestViewSchema = sessionViewSchema.extend({
  adventure: adventureSummarySchema.extend({
    parentPreview: z.string().min(1).max(2000).optional(),
  }),
  remindParent: z.boolean(),
});
export type GuestView = z.infer<typeof guestViewSchema>;
