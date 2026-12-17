import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  createAuthSession,
  findActiveAuthSession,
  revokeAllAuthSessions,
  revokeAuthSession,
} from '../src/repositories/auth-sessions.ts';
import { changePassword, softDeleteUser } from '../src/repositories/users.ts';
import { users } from '../src/schema/accounts.ts';
import { authSessions } from '../src/schema/auth.ts';
import { makeParent, useTestDatabase } from './helpers.ts';

const { db } = useTestDatabase();

const IDLE = 7 * 24 * 60 * 60;
const hash = (char: string) => char.repeat(64);
const inDays = (days: number) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);

async function login(userId: string, tokenHash: string) {
  return createAuthSession(db, { userId, tokenHash, expiresAt: inDays(30) });
}

const find = (tokenHash: string) =>
  findActiveAuthSession(db, { tokenHash, idleTimeoutSeconds: IDLE });

describe('auth sessions', () => {
  it('resolves a live session to its parent', async () => {
    const parent = await makeParent(db);
    const session = await login(parent.id, hash('a'));
    await expect(find(hash('a'))).resolves.toMatchObject({
      sessionId: session.id,
      userId: parent.id,
      email: parent.email,
    });
    await expect(find(hash('b'))).resolves.toBeUndefined();
  });

  it('rejects revoked, expired and idle sessions', async () => {
    const parent = await makeParent(db);
    const revoked = await login(parent.id, hash('a'));
    await revokeAuthSession(db, revoked.id);

    const expired = await login(parent.id, hash('b'));
    await db.execute(
      sql`UPDATE auth_sessions SET created_at = now() - interval '31 days', last_seen_at = now(), expires_at = now() - interval '1 day' WHERE id = ${expired.id}`,
    );

    const idle = await login(parent.id, hash('c'));
    await db.execute(
      sql`UPDATE auth_sessions SET last_seen_at = now() - interval '8 days' WHERE id = ${idle.id}`,
    );

    await expect(find(hash('a'))).resolves.toBeUndefined();
    await expect(find(hash('b'))).resolves.toBeUndefined();
    await expect(find(hash('c'))).resolves.toBeUndefined();
  });

  it('refreshes last_seen_at only when it is stale', async () => {
    const parent = await makeParent(db);
    const session = await login(parent.id, hash('a'));
    await db.execute(
      sql`UPDATE auth_sessions SET last_seen_at = now() - interval '1 hour' WHERE id = ${session.id}`,
    );
    await find(hash('a'));
    const [row] = await db
      .select({ fresh: sql<boolean>`${authSessions.lastSeenAt} > now() - interval '1 minute'` })
      .from(authSessions)
      .where(eq(authSessions.id, session.id));
    expect(row?.fresh).toBe(true);
  });

  it('revokes all sessions except the one kept', async () => {
    const parent = await makeParent(db);
    const kept = await login(parent.id, hash('a'));
    await login(parent.id, hash('b'));
    await revokeAllAuthSessions(db, { userId: parent.id, exceptSessionId: kept.id });
    await expect(find(hash('a'))).resolves.toBeDefined();
    await expect(find(hash('b'))).resolves.toBeUndefined();
  });

  it('changing the password revokes old sessions and opens a new one', async () => {
    const parent = await makeParent(db);
    await login(parent.id, hash('a'));
    const result = await changePassword(db, {
      userId: parent.id,
      passwordHash: 'new-hash',
      newTokenHash: hash('b'),
      expiresAt: inDays(30),
    });
    expect(result).toBeDefined();
    await expect(find(hash('a'))).resolves.toBeUndefined();
    await expect(find(hash('b'))).resolves.toMatchObject({ userId: parent.id });
    const [row] = await db
      .select({ passwordHash: users.passwordHash })
      .from(users)
      .where(eq(users.id, parent.id));
    expect(row?.passwordHash).toBe('new-hash');
  });

  it('deleting the account ends every session', async () => {
    const parent = await makeParent(db);
    await login(parent.id, hash('a'));
    await softDeleteUser(db, parent.id);
    await expect(find(hash('a'))).resolves.toBeUndefined();
    const live = await db
      .select({ id: authSessions.id })
      .from(authSessions)
      .where(sql`${authSessions.revokedAt} IS NULL`);
    expect(live).toEqual([]);
  });

  it('stores only a SHA-256 hex digest', async () => {
    const parent = await makeParent(db);
    await expect(login(parent.id, 'raw-token-value')).rejects.toThrow();
  });
});
