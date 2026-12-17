import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { PG_UNIQUE_VIOLATION, postgresError, type Database } from '../client.ts';
import { childProfiles, users } from '../schema/accounts.ts';
import { OPEN_SESSION_STATUSES } from '../schema/enums.ts';
import { adventureSessions } from '../schema/sessions.ts';
import { createAuthSession, revokeAllAuthSessions } from './auth-sessions.ts';

/** A parent account without its credential. */
export interface User {
  id: string;
  email: string;
  createdAt: Date;
  updatedAt: Date;
}

/** Includes the password hash: only for the authentication flow, never for responses. */
export interface UserWithCredential extends User {
  passwordHash: string;
}

const userColumns = {
  id: users.id,
  email: users.email,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export type CreateUserResult = { ok: true; user: User } | { ok: false; reason: 'email_taken' };

export async function createUser(
  db: Database,
  input: { email: string; passwordHash: string },
): Promise<CreateUserResult> {
  try {
    const [user] = await db
      .insert(users)
      .values({ email: normaliseEmail(input.email), passwordHash: input.passwordHash })
      .returning(userColumns);
    if (!user) throw new Error('insert returned no row');
    return { ok: true, user };
  } catch (error) {
    const pgError = postgresError(error);
    if (pgError?.code === PG_UNIQUE_VIOLATION && pgError.constraint === 'users_email_active_key') {
      return { ok: false, reason: 'email_taken' };
    }
    throw error;
  }
}

export async function findActiveUserById(db: Database, userId: string): Promise<User | undefined> {
  const [user] = await db
    .select(userColumns)
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  return user;
}

export async function findActiveUserWithCredentialByEmail(
  db: Database,
  email: string,
): Promise<UserWithCredential | undefined> {
  const [user] = await db
    .select({ ...userColumns, passwordHash: users.passwordHash })
    .from(users)
    .where(and(eq(users.email, normaliseEmail(email)), isNull(users.deletedAt)));
  return user;
}

/** For re-authentication of a signed-in parent (password change, account deletion). */
export async function findActiveUserWithCredentialById(
  db: Database,
  userId: string,
): Promise<UserWithCredential | undefined> {
  const [user] = await db
    .select({ ...userColumns, passwordHash: users.passwordHash })
    .from(users)
    .where(and(eq(users.id, userId), isNull(users.deletedAt)));
  return user;
}

/**
 * Replaces the password hash, revokes every login session of the parent and opens a new one for
 * the caller, in one transaction (ADR 0005). Returns undefined if the account is gone.
 */
export async function changePassword(
  db: Database,
  input: { userId: string; passwordHash: string; newTokenHash: string; expiresAt: Date },
): Promise<{ sessionId: string } | undefined> {
  return db.transaction(async (tx) => {
    const updated = await tx
      .update(users)
      .set({ passwordHash: input.passwordHash, updatedAt: sql`now()` })
      .where(and(eq(users.id, input.userId), isNull(users.deletedAt)))
      .returning({ id: users.id });
    if (updated.length === 0) return undefined;
    await revokeAllAuthSessions(tx, { userId: input.userId });
    const session = await createAuthSession(tx, {
      userId: input.userId,
      tokenHash: input.newTokenHash,
      expiresAt: input.expiresAt,
    });
    return { sessionId: session.id };
  });
}

/**
 * Soft-deletes an account and its child profiles, abandons their open sessions and revokes every
 * login session, in one transaction. A later purge job removes the rows (retention policy pending). Returns false when
 * the account does not exist or is already deleted.
 */
export async function softDeleteUser(db: Database, userId: string): Promise<boolean> {
  return db.transaction(async (tx) => {
    const deleted = await tx
      .update(users)
      .set({ deletedAt: sql`now()` })
      .where(and(eq(users.id, userId), isNull(users.deletedAt)))
      .returning({ id: users.id });
    if (deleted.length === 0) return false;
    await tx
      .update(childProfiles)
      .set({ deletedAt: sql`now()` })
      .where(and(eq(childProfiles.userId, userId), isNull(childProfiles.deletedAt)));
    await tx
      .update(adventureSessions)
      .set({ status: 'abandoned', lastActivityAt: sql`now()` })
      .where(
        and(
          eq(adventureSessions.userId, userId),
          inArray(adventureSessions.status, [...OPEN_SESSION_STATUSES]),
        ),
      );
    await revokeAllAuthSessions(tx, { userId });
    return true;
  });
}
