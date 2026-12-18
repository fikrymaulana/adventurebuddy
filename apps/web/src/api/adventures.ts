import {
  adventureSummarySchema,
  sessionConflictResponseSchema,
  sessionViewSchema,
  type AdventureCommand,
  type SessionView,
} from '@adventure-buddy/contracts';
import { z } from 'zod';
import { apiRequest, type ApiFailure } from './client.ts';

const adventureListSchema = z.object({ items: z.array(adventureSummarySchema) });

export const listAdventures = () =>
  apiRequest('/api/v1/adventures', { schema: adventureListSchema });

/** Starts an adventure for a child, or resumes the child's open session for it. */
export const startSession = (childProfileId: string, adventureId: string) =>
  apiRequest('/api/v1/adventure-sessions', {
    method: 'POST',
    body: { childProfileId, adventureId },
    schema: sessionViewSchema,
  });

export const getSession = (sessionId: string) =>
  apiRequest(`/api/v1/adventure-sessions/${encodeURIComponent(sessionId)}`, {
    schema: sessionViewSchema,
  });

/** Ends a session without needing its current version. Repeatable. */
export const abandonSession = (sessionId: string) =>
  apiRequest(`/api/v1/adventure-sessions/${encodeURIComponent(sessionId)}/abandon`, {
    method: 'POST',
    schema: sessionViewSchema,
  });

/** A command waiting for an answer. Retrying sends the same key, so it is applied once. */
export interface PendingCommand {
  command: AdventureCommand;
  expectedSessionVersion: number;
  idempotencyKey: string;
}

export function newPendingCommand(command: AdventureCommand, view: SessionView): PendingCommand {
  return {
    command,
    expectedSessionVersion: view.session.sessionVersion,
    idempotencyKey: crypto.randomUUID(),
  };
}

export const sendCommand = (sessionId: string, pending: PendingCommand) =>
  apiRequest(`/api/v1/adventure-sessions/${encodeURIComponent(sessionId)}/commands`, {
    method: 'POST',
    body: {
      ...pending.command,
      expectedSessionVersion: pending.expectedSessionVersion,
      idempotencyKey: pending.idempotencyKey,
    },
    schema: sessionViewSchema,
  });

/** The current view carried by a `session_conflict` failure, if it is one. */
export function conflictView(failure: ApiFailure): SessionView | undefined {
  if (failure.code !== 'session_conflict') return undefined;
  const parsed = sessionConflictResponseSchema.safeParse(failure.body);
  return parsed.success ? parsed.data.current : undefined;
}
