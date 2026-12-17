import { and, asc, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../client.ts';
import { adventureEvents, adventureSessions } from '../schema/sessions.ts';

export interface NewSessionEvent {
  eventType: string;
  metadata?: Record<string, unknown>;
}

export interface SessionEvent {
  sequence: number;
  eventType: string;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

/**
 * Appends one event inside the caller's transaction, so the event and the state change it
 * records commit together. `sequence` is the session version the change produced.
 */
export async function appendSessionEvent(
  tx: Transaction,
  input: { sessionId: string; sequence: number; event: NewSessionEvent },
): Promise<void> {
  await tx.insert(adventureEvents).values({
    sessionId: input.sessionId,
    sequence: input.sequence,
    eventType: input.event.eventType,
    metadata: input.event.metadata ?? {},
  });
}

/** A session's events in order, only if the session belongs to `userId`. */
export async function listSessionEvents(
  db: Database,
  input: { userId: string; sessionId: string },
): Promise<SessionEvent[]> {
  return db
    .select({
      sequence: adventureEvents.sequence,
      eventType: adventureEvents.eventType,
      metadata: adventureEvents.metadata,
      createdAt: adventureEvents.createdAt,
    })
    .from(adventureEvents)
    .innerJoin(adventureSessions, eq(adventureSessions.id, adventureEvents.sessionId))
    .where(
      and(
        eq(adventureEvents.sessionId, input.sessionId),
        eq(adventureSessions.userId, input.userId),
      ),
    )
    .orderBy(asc(adventureEvents.sequence));
}
