import { and, asc, eq, getTableColumns, gt, inArray, isNull, lte, sql } from 'drizzle-orm';
import { postgresError, type Database, type Transaction } from '../client.ts';
import { childProfiles } from '../schema/accounts.ts';
import { adventureCatalogue, contentPublications } from '../schema/content.ts';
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
  | { ok: false; reason: 'child_not_found' | 'adventure_unavailable' }
  /** The child already has an open session for this adventure; it is returned to resume. */
  | { ok: false; reason: 'already_open'; session: SessionRecord };

const ONE_OPEN_CONSTRAINT = 'adventure_sessions_one_open_key';

/** Marks overdue open sessions as expired, recording an event for each. */
async function expireDue(tx: Transaction, where: ReturnType<typeof and>): Promise<void> {
  const expired = await tx
    .update(adventureSessions)
    .set({
      status: 'expired',
      sessionVersion: sql`${adventureSessions.sessionVersion} + 1`,
    })
    .where(and(where, isOpen, lte(adventureSessions.expiresAt, sql`now()`)))
    .returning({ id: adventureSessions.id, sessionVersion: adventureSessions.sessionVersion });
  for (const session of expired) {
    await appendSessionEvent(tx, {
      sessionId: session.id,
      sequence: session.sessionVersion,
      event: { eventType: 'session.expired' },
    });
  }
}

/** Expires the session if it is open and past `expiresAt`. Safe to call on every read. */
export async function expireSessionIfDue(db: Database, sessionId: string): Promise<void> {
  await db.transaction((tx) => expireDue(tx, eq(adventureSessions.id, sessionId)));
}

/**
 * Starts a session pinned to `contentVersion` and records its first event, in one transaction.
 * The child must be an active profile of `userId` (also enforced by a composite foreign key) and
 * the adventure must be published at that version. A child has at most one open session per
 * adventure: an existing one is returned as `already_open` instead (after expiring it if due).
 */
export async function createSession(db: Database, input: NewSession): Promise<CreateSessionResult> {
  try {
    return await insertSession(db, input);
  } catch (error) {
    // A concurrent start won the race for the one open session; return that one.
    if (postgresError(error)?.constraint !== ONE_OPEN_CONSTRAINT) throw error;
    return insertSession(db, input);
  }
}

export interface NewSession {
  userId: string;
  childProfileId: string;
  adventureId: string;
  contentVersion: string;
  currentNodeKey: string;
  state: Record<string, unknown>;
  expiresAt: Date;
  event: NewSessionEvent;
}

async function insertSession(db: Database, input: NewSession): Promise<CreateSessionResult> {
  return db.transaction(async (tx) => {
    const [child] = await tx
      .select({ id: childProfiles.id, ageBand: childProfiles.ageBand })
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
      .select({ id: adventureCatalogue.id, ageBands: adventureCatalogue.ageBands })
      .from(adventureCatalogue)
      .where(
        and(
          eq(adventureCatalogue.id, input.adventureId),
          eq(adventureCatalogue.status, 'published'),
          eq(adventureCatalogue.publishedVersion, input.contentVersion),
        ),
      );
    if (!adventure?.ageBands.includes(child.ageBand))
      return { ok: false, reason: 'adventure_unavailable' };

    const sameAdventure = and(
      eq(adventureSessions.childProfileId, input.childProfileId),
      eq(adventureSessions.adventureId, input.adventureId),
    );
    await expireDue(tx, sameAdventure);
    const [open] = await tx.select().from(adventureSessions).where(and(sameAdventure, isOpen));
    if (open) return { ok: false, reason: 'already_open', session: open };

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
      /** New expiry, for sessions that stay open (sliding inactivity window). */
      expiresAt?: Date;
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
        ...(input.next.expiresAt ? { expiresAt: input.next.expiresAt } : {}),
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

/** A session with what is needed to load its pinned pack. Server-only. */
export interface SessionContext {
  session: SessionRecord;
  contentKey: string;
  /** The pinned version's publication; `withdrawn` ends the session. */
  publication: { status: 'draft' | 'published' | 'withdrawn'; checksum: string };
}

/**
 * Loads a session owned by `userId` (child profile not deleted), first expiring it if overdue,
 * together with the content key and the publication of its pinned version.
 */
export async function findSessionContext(
  db: Database,
  input: { userId: string; sessionId: string },
): Promise<SessionContext | undefined> {
  await expireSessionIfDue(db, input.sessionId);
  const [row] = await db
    .select({
      session: sessionColumns,
      contentKey: adventureCatalogue.contentKey,
      publicationStatus: contentPublications.status,
      checksum: contentPublications.checksum,
    })
    .from(adventureSessions)
    .innerJoin(childProfiles, eq(childProfiles.id, adventureSessions.childProfileId))
    .innerJoin(adventureCatalogue, eq(adventureCatalogue.id, adventureSessions.adventureId))
    .innerJoin(
      contentPublications,
      and(
        eq(contentPublications.contentKey, adventureCatalogue.contentKey),
        eq(contentPublications.version, adventureSessions.contentVersion),
      ),
    )
    .where(
      and(
        eq(adventureSessions.id, input.sessionId),
        eq(adventureSessions.userId, input.userId),
        isNull(childProfiles.deletedAt),
      ),
    );
  if (!row) return undefined;
  return {
    session: row.session,
    contentKey: row.contentKey,
    publication: { status: row.publicationStatus, checksum: row.checksum },
  };
}
