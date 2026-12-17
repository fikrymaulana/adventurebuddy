import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../client.ts';
import { users } from '../schema/accounts.ts';
import { authSessions } from '../schema/auth.ts';

/** `last_seen_at` is refreshed at most this often, so most requests need no write. */
const TOUCH_INTERVAL_SECONDS = 5 * 60;

export interface ActiveAuthSession {
  sessionId: string;
  userId: string;
  email: string;
  userCreatedAt: Date;
}

export async function createAuthSession(
  db: Database | Transaction,
  input: { userId: string; tokenHash: string; expiresAt: Date },
): Promise<{ id: string }> {
  const [session] = await db
    .insert(authSessions)
    .values({ userId: input.userId, tokenHash: input.tokenHash, expiresAt: input.expiresAt })
    .returning({ id: authSessions.id });
  if (!session) throw new Error('insert returned no row');
  return session;
}

/**
 * Resolves a cookie token hash to its parent. Returns undefined when the session is unknown,
 * revoked, past its absolute expiry, idle for longer than `idleTimeoutSeconds`, or belongs to a
 * deleted account. Refreshes `last_seen_at` when it is more than a few minutes old.
 */
export async function findActiveAuthSession(
  db: Database,
  input: { tokenHash: string; idleTimeoutSeconds: number },
): Promise<ActiveAuthSession | undefined> {
  const [row] = await db
    .select({
      sessionId: authSessions.id,
      userId: users.id,
      email: users.email,
      userCreatedAt: users.createdAt,
      stale: sql<boolean>`${authSessions.lastSeenAt} < now() - make_interval(secs => ${TOUCH_INTERVAL_SECONDS})`,
    })
    .from(authSessions)
    .innerJoin(users, eq(users.id, authSessions.userId))
    .where(
      and(
        eq(authSessions.tokenHash, input.tokenHash),
        isNull(authSessions.revokedAt),
        isNull(users.deletedAt),
        gt(authSessions.expiresAt, sql`now()`),
        gt(
          authSessions.lastSeenAt,
          sql`now() - make_interval(secs => ${input.idleTimeoutSeconds})`,
        ),
      ),
    );
  if (!row) return undefined;
  if (row.stale) {
    await db
      .update(authSessions)
      .set({ lastSeenAt: sql`now()` })
      .where(eq(authSessions.id, row.sessionId));
  }
  return {
    sessionId: row.sessionId,
    userId: row.userId,
    email: row.email,
    userCreatedAt: row.userCreatedAt,
  };
}

export async function revokeAuthSession(db: Database, sessionId: string): Promise<void> {
  await db
    .update(authSessions)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(authSessions.id, sessionId), isNull(authSessions.revokedAt)));
}

/** Revokes every live session of a parent, optionally keeping one. */
export async function revokeAllAuthSessions(
  db: Database | Transaction,
  input: { userId: string; exceptSessionId?: string },
): Promise<void> {
  await db
    .update(authSessions)
    .set({ revokedAt: sql`now()` })
    .where(
      and(
        eq(authSessions.userId, input.userId),
        isNull(authSessions.revokedAt),
        input.exceptSessionId === undefined
          ? undefined
          : ne(authSessions.id, input.exceptSessionId),
      ),
    );
}
