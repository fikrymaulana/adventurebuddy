import { and, asc, eq, getTableColumns, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '../client.ts';
import { childProfiles } from '../schema/accounts.ts';
import { adventureCatalogue } from '../schema/content.ts';
import { OPEN_SESSION_STATUSES, type SESSION_STATUSES } from '../schema/enums.ts';
import { adventureCompletions, adventureSessions } from '../schema/sessions.ts';
import { appendSessionEvent, type NewSessionEvent } from './events.ts';

type SessionStatus = (typeof SESSION_STATUSES)[number];

/**
 * The full server-side session, including `currentNodeKey` and `state`. Never send this to the
 * browser: map it to the session summary contract and the current interaction DTO.
 */
export type SessionRecord = typeof adventureSessions.$inferSelect;

const sessionColumns = getTableColumns(adventureSessions);
const isOpen = inArray(adventureSessions.status, [...OPEN_SESSION_STATUSES]);

export type CreateSessionResult =
  | { ok: true; session: SessionRecord }
  | { ok: false; reason: 'child_not_found' | 'adventure_unavailable' };

/**
 * Starts a session pinned to `contentVersion` and records its first event, in one transaction.
 * The child must be an active profile of `userId` (also enforced by a composite foreign key) and
 * the adventure must be published at that version.
 */
export async function createSession(
  db: Database,
  input: {
    userId: string;
    childProfileId: string;
    adventureId: string;
    contentVersion: string;
    currentNodeKey: string;
    state: Record<string, unknown>;
    expiresAt: Date;
    event: NewSessionEvent;
  },
): Promise<CreateSessionResult> {
  return db.transaction(async (tx) => {
    const [child] = await tx
      .select({ id: childProfiles.id })
      .from(childProfiles)
      .where(
        and(
          eq(childProfiles.id, input.childProfileId),
          eq(childProfiles.userId, input.userId),
          isNull(childProfiles.deletedAt),
        ),
      );
    if (!child) return { ok: false, reason: 'child_not_found' };

    const [adventure] = await tx
      .select({ id: adventureCatalogue.id })
      .from(adventureCatalogue)
      .where(
        and(
          eq(adventureCatalogue.id, input.adventureId),
          eq(adventureCatalogue.status, 'published'),
          eq(adventureCatalogue.publishedVersion, input.contentVersion),
        ),
      );
    if (!adventure) return { ok: false, reason: 'adventure_unavailable' };

    const [session] = await tx
      .insert(adventureSessions)
      .values({
        userId: input.userId,
        childProfileId: input.childProfileId,
        adventureId: input.adventureId,
        contentVersion: input.contentVersion,
        currentNodeKey: input.currentNodeKey,
        state: input.state,
        expiresAt: input.expiresAt,
      })
      .returning();
    if (!session) throw new Error('insert returned no row');
    await appendSessionEvent(tx, {
      sessionId: session.id,
      sequence: session.sessionVersion,
      event: input.event,
    });
    return { ok: true, session };
  });
}

/** Returns the session only if it belongs to `userId` and its child profile is not deleted. */
export async function findSessionForUser(
  db: Database,
  input: { userId: string; sessionId: string },
): Promise<SessionRecord | undefined> {
  const [session] = await db
    .select(sessionColumns)
    .from(adventureSessions)
    .innerJoin(childProfiles, eq(childProfiles.id, adventureSessions.childProfileId))
    .where(
      and(
        eq(adventureSessions.id, input.sessionId),
        eq(adventureSessions.userId, input.userId),
        isNull(childProfiles.deletedAt),
      ),
    );
  return session;
}

/** Active and paused sessions for one child, oldest first, scoped to the parent. */
export async function listOpenSessionsForChild(
  db: Database,
  input: { userId: string; childProfileId: string },
): Promise<SessionRecord[]> {
  return db
    .select(sessionColumns)
    .from(adventureSessions)
    .innerJoin(childProfiles, eq(childProfiles.id, adventureSessions.childProfileId))
    .where(
      and(
        eq(adventureSessions.childProfileId, input.childProfileId),
        eq(adventureSessions.userId, input.userId),
        isNull(childProfiles.deletedAt),
        isOpen,
      ),
    )
    .orderBy(asc(adventureSessions.startedAt));
}

export type TransitionResult =
  | { ok: true; session: SessionRecord }
  | { ok: false; reason: 'not_found' | 'not_open' | 'expired' | 'version_conflict' };

/**
 * Applies one engine-computed transition with optimistic concurrency. The update only matches
 * when the session belongs to `userId`, is open, has not expired, and is still at
 * `expectedVersion`; the version is then incremented, the event appended with that version as its
 * sequence, and a completion recorded when the new status is `completed`, all in one transaction.
 *
 * The next node, state and reward come from the engine, never from the client.
 */
export async function applySessionTransition(
  db: Database,
  input: {
    userId: string;
    sessionId: string;
    expectedVersion: number;
    next: {
      currentNodeKey: string;
      state: Record<string, unknown>;
      status: Extract<SessionStatus, 'active' | 'paused' | 'completed' | 'abandoned'>;
    };
    event: NewSessionEvent;
    rewardKey?: string;
  },
): Promise<TransitionResult> {
  return db.transaction(async (tx) => {
    const completing = input.next.status === 'completed';
    const [session] = await tx
      .update(adventureSessions)
      .set({
        currentNodeKey: input.next.currentNodeKey,
        state: input.next.state,
        status: input.next.status,
        sessionVersion: sql`${adventureSessions.sessionVersion} + 1`,
        lastActivityAt: sql`now()`,
        ...(completing ? { completedAt: sql`now()` } : {}),
      })
      .where(
        and(
          eq(adventureSessions.id, input.sessionId),
          eq(adventureSessions.userId, input.userId),
          eq(adventureSessions.sessionVersion, input.expectedVersion),
          isOpen,
          gt(adventureSessions.expiresAt, sql`now()`),
        ),
      )
      .returning();

    if (!session) {
      const [current] = await tx
        .select({
          status: adventureSessions.status,
          sessionVersion: adventureSessions.sessionVersion,
          expired: sql<boolean>`${adventureSessions.expiresAt} <= now()`,
        })
        .from(adventureSessions)
        .where(
          and(
            eq(adventureSessions.id, input.sessionId),
            eq(adventureSessions.userId, input.userId),
          ),
        );
      if (!current) return { ok: false, reason: 'not_found' };
      if (!(OPEN_SESSION_STATUSES as readonly string[]).includes(current.status)) {
        return { ok: false, reason: 'not_open' };
      }
      if (current.expired) return { ok: false, reason: 'expired' };
      return { ok: false, reason: 'version_conflict' };
    }

    await appendSessionEvent(tx, {
      sessionId: session.id,
      sequence: session.sessionVersion,
      event: input.event,
    });
    if (completing) {
      await tx.insert(adventureCompletions).values({
        sessionId: session.id,
        childProfileId: session.childProfileId,
        adventureId: session.adventureId,
        rewardKey: input.rewardKey ?? null,
      });
    }
    return { ok: true, session };
  });
}
