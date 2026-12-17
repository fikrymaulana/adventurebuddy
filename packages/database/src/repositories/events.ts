import { and, asc, eq } from 'drizzle-orm';
import type { Database, Transaction } from '../client.ts';
import { adventureEvents, adventureSessions } from '../schema/sessions.ts';

export interface NewSessionEvent {
  eventType: string;
  metadata?: Record<string, unknown>;
  /** Present for client commands: the retry key and a hash of the command it identified. */
  idempotencyKey?: string;
  commandHash?: string;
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
    idempotencyKey: input.event.idempotencyKey ?? null,
    commandHash: input.event.commandHash ?? null,
  });
}

/**
 * The command previously accepted under this retry key, if any. Callers check the session's
 * owner before calling.
 */
export async function findCommandReceipt(
  db: Database,
  input: { sessionId: string; idempotencyKey: string },
): Promise<{ commandHash: string; sequence: number } | undefined> {
  const [row] = await db
    .select({ commandHash: adventureEvents.commandHash, sequence: adventureEvents.sequence })
    .from(adventureEvents)
    .where(
      and(
        eq(adventureEvents.sessionId, input.sessionId),
        eq(adventureEvents.idempotencyKey, input.idempotencyKey),
      ),
    );
  return row?.commandHash == null
    ? undefined
    : { commandHash: row.commandHash, sequence: row.sequence };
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
