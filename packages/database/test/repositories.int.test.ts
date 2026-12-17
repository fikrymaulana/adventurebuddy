import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { findPublishedAdventure, listPublishedAdventures } from '../src/repositories/catalogue.ts';
import {
  findChildProfile,
  listChildProfiles,
  softDeleteChildProfile,
  updateChildProfile,
} from '../src/repositories/child-profiles.ts';
import { listCompletionsForChild } from '../src/repositories/completions.ts';
import { listSessionEvents } from '../src/repositories/events.ts';
import {
  applySessionTransition,
  createSession,
  findSessionForUser,
  listOpenSessionsForChild,
} from '../src/repositories/sessions.ts';
import {
  findActiveUserById,
  findActiveUserWithCredentialByEmail,
  softDeleteUser,
} from '../src/repositories/users.ts';
import { adventureCatalogue } from '../src/schema/content.ts';
import { adventureSessions } from '../src/schema/sessions.ts';
import {
  inOneHour,
  makeChild,
  makeParent,
  makePublishedAdventure,
  useTestDatabase,
} from './helpers.ts';

const { db } = useTestDatabase();

async function setUp() {
  const parent = await makeParent(db, 'parent');
  const stranger = await makeParent(db, 'stranger');
  const child = await makeChild(db, parent.id);
  const adventure = await makePublishedAdventure(db);
  const created = await createSession(db, {
    userId: parent.id,
    childProfileId: child.id,
    adventureId: adventure.id,
    contentVersion: '1.0.0',
    currentNodeKey: 'start',
    state: { visited: 1 },
    expiresAt: inOneHour(),
    event: { eventType: 'session.started' },
  });
  if (!created.ok) throw new Error(created.reason);
  return { parent, stranger, child, adventure, session: created.session };
}

const step = { currentNodeKey: 'next', state: { visited: 2 }, status: 'active' } as const;

describe('child profiles repository', () => {
  it('scopes reads and writes to the owning parent', async () => {
    const { parent, stranger, child } = await setUp();
    const ids = { childProfileId: child.id };

    await expect(findChildProfile(db, { userId: stranger.id, ...ids })).resolves.toBeUndefined();
    await expect(listChildProfiles(db, stranger.id)).resolves.toEqual([]);
    await expect(
      updateChildProfile(db, { userId: stranger.id, ...ids, changes: { nickname: 'Taken' } }),
    ).resolves.toBeUndefined();
    await expect(softDeleteChildProfile(db, { userId: stranger.id, ...ids })).resolves.toBe(false);

    await expect(
      updateChildProfile(db, { userId: parent.id, ...ids, changes: { ageBand: '6-8' } }),
    ).resolves.toMatchObject({ nickname: 'Sky', ageBand: '6-8' });
  });

  it('hides a deleted profile and abandons its open sessions', async () => {
    const { parent, child, session } = await setUp();
    await expect(
      softDeleteChildProfile(db, { userId: parent.id, childProfileId: child.id }),
    ).resolves.toBe(true);

    await expect(
      findChildProfile(db, { userId: parent.id, childProfileId: child.id }),
    ).resolves.toBeUndefined();
    await expect(
      findSessionForUser(db, { userId: parent.id, sessionId: session.id }),
    ).resolves.toBeUndefined();
    const [row] = await db
      .select({ status: adventureSessions.status })
      .from(adventureSessions)
      .where(eq(adventureSessions.id, session.id));
    expect(row?.status).toBe('abandoned');
  });
});

describe('users repository', () => {
  it('hides a deleted account and its profiles', async () => {
    const { parent } = await setUp();
    await expect(softDeleteUser(db, parent.id)).resolves.toBe(true);
    await expect(softDeleteUser(db, parent.id)).resolves.toBe(false);
    await expect(findActiveUserById(db, parent.id)).resolves.toBeUndefined();
    await expect(findActiveUserWithCredentialByEmail(db, parent.email)).resolves.toBeUndefined();
    await expect(listChildProfiles(db, parent.id)).resolves.toEqual([]);
  });

  it('does not return the password hash from ordinary lookups', async () => {
    const { parent } = await setUp();
    const user = await findActiveUserById(db, parent.id);
    expect(user).toBeDefined();
    expect(user).not.toHaveProperty('passwordHash');
  });
});

describe('catalogue repository', () => {
  it('lists published entries only, with display metadata only', async () => {
    await setUp();
    await db.insert(adventureCatalogue).values({
      contentKey: 'draft-pack',
      title: 'Draft',
      summary: 'Not yet published.',
      parentPreview: 'P',
      ageBands: ['6-8'],
      estimatedMinutes: 5,
      supervisionLevel: 'adult_participates',
      setting: 'outdoor',
    });

    const list = await listPublishedAdventures(db);
    expect(list.map((entry) => entry.title)).toEqual(['Test adventure']);
    expect(Object.keys(list[0] ?? {}).sort()).toEqual(
      [
        'activityCategories',
        'ageBands',
        'estimatedMinutes',
        'id',
        'setting',
        'summary',
        'supervisionLevel',
        'title',
      ].sort(),
    );
  });

  it('does not return a withdrawn adventure', async () => {
    const { adventure } = await setUp();
    await db
      .update(adventureCatalogue)
      .set({ status: 'withdrawn' })
      .where(eq(adventureCatalogue.id, adventure.id));
    await expect(findPublishedAdventure(db, adventure.id)).resolves.toBeUndefined();
  });
});

describe('sessions repository', () => {
  it('refuses to start a session for another parent’s child', async () => {
    const { stranger, child, adventure } = await setUp();
    await expect(
      createSession(db, {
        userId: stranger.id,
        childProfileId: child.id,
        adventureId: adventure.id,
        contentVersion: '1.0.0',
        currentNodeKey: 'start',
        state: {},
        expiresAt: inOneHour(),
        event: { eventType: 'session.started' },
      }),
    ).resolves.toEqual({ ok: false, reason: 'child_not_found' });
  });

  it('refuses to start a session on a version that is not published', async () => {
    const { parent, child, adventure } = await setUp();
    await expect(
      createSession(db, {
        userId: parent.id,
        childProfileId: child.id,
        adventureId: adventure.id,
        contentVersion: '9.9.9',
        currentNodeKey: 'start',
        state: {},
        expiresAt: inOneHour(),
        event: { eventType: 'session.started' },
      }),
    ).resolves.toEqual({ ok: false, reason: 'adventure_unavailable' });
  });

  it('hides a session from other parents', async () => {
    const { parent, stranger, child, session } = await setUp();
    await expect(
      findSessionForUser(db, { userId: stranger.id, sessionId: session.id }),
    ).resolves.toBeUndefined();
    await expect(
      listOpenSessionsForChild(db, { userId: stranger.id, childProfileId: child.id }),
    ).resolves.toEqual([]);
    await expect(
      listSessionEvents(db, { userId: stranger.id, sessionId: session.id }),
    ).resolves.toEqual([]);
    await expect(
      applySessionTransition(db, {
        userId: stranger.id,
        sessionId: session.id,
        expectedVersion: 1,
        next: step,
        event: { eventType: 'command.accepted' },
      }),
    ).resolves.toEqual({ ok: false, reason: 'not_found' });
    await expect(
      findSessionForUser(db, { userId: parent.id, sessionId: session.id }),
    ).resolves.toMatchObject({ sessionVersion: 1, currentNodeKey: 'start' });
  });

  it('advances the version and appends an event per transition', async () => {
    const { parent, session } = await setUp();
    const result = await applySessionTransition(db, {
      userId: parent.id,
      sessionId: session.id,
      expectedVersion: 1,
      next: step,
      event: { eventType: 'command.accepted', metadata: { command: 'choose' } },
    });
    expect(result).toMatchObject({
      ok: true,
      session: { sessionVersion: 2, currentNodeKey: 'next' },
    });

    const events = await listSessionEvents(db, { userId: parent.id, sessionId: session.id });
    expect(events.map((event) => [event.sequence, event.eventType])).toEqual([
      [1, 'session.started'],
      [2, 'command.accepted'],
    ]);
  });

  it('rejects a stale version and leaves the session unchanged', async () => {
    const { parent, session } = await setUp();
    const transition = {
      userId: parent.id,
      sessionId: session.id,
      expectedVersion: 1,
      next: step,
      event: { eventType: 'command.accepted' },
    };
    await expect(applySessionTransition(db, transition)).resolves.toMatchObject({ ok: true });
    await expect(applySessionTransition(db, transition)).resolves.toEqual({
      ok: false,
      reason: 'version_conflict',
    });
    await expect(
      listSessionEvents(db, { userId: parent.id, sessionId: session.id }),
    ).resolves.toHaveLength(2);
  });

  it('lets only one of two concurrent transitions win', async () => {
    const { parent, session } = await setUp();
    const transition = {
      userId: parent.id,
      sessionId: session.id,
      expectedVersion: 1,
      next: step,
      event: { eventType: 'command.accepted' },
    };
    const results = await Promise.all([
      applySessionTransition(db, transition),
      applySessionTransition(db, transition),
    ]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toEqual([
      { ok: false, reason: 'version_conflict' },
    ]);
  });

  it('records a completion and then refuses further transitions', async () => {
    const { parent, child, adventure, session } = await setUp();
    await expect(
      applySessionTransition(db, {
        userId: parent.id,
        sessionId: session.id,
        expectedVersion: 1,
        next: { currentNodeKey: 'end', state: {}, status: 'completed' },
        event: { eventType: 'session.completed' },
        rewardKey: 'star',
      }),
    ).resolves.toMatchObject({ ok: true, session: { status: 'completed' } });

    await expect(
      listCompletionsForChild(db, { userId: parent.id, childProfileId: child.id }),
    ).resolves.toMatchObject([
      { sessionId: session.id, adventureId: adventure.id, rewardKey: 'star' },
    ]);

    await expect(
      applySessionTransition(db, {
        userId: parent.id,
        sessionId: session.id,
        expectedVersion: 2,
        next: step,
        event: { eventType: 'command.accepted' },
      }),
    ).resolves.toEqual({ ok: false, reason: 'not_open' });
  });

  it('refuses a transition after the session has expired', async () => {
    const { parent, session } = await setUp();
    await db.execute(
      sql`UPDATE adventure_sessions SET started_at = now() - interval '2 hours', expires_at = now() - interval '1 minute' WHERE id = ${session.id}`,
    );
    await expect(
      applySessionTransition(db, {
        userId: parent.id,
        sessionId: session.id,
        expectedVersion: 1,
        next: step,
        event: { eventType: 'command.accepted' },
      }),
    ).resolves.toEqual({ ok: false, reason: 'expired' });
  });

  it('hides completions from other parents', async () => {
    const { stranger, child } = await setUp();
    await expect(
      listCompletionsForChild(db, { userId: stranger.id, childProfileId: child.id }),
    ).resolves.toEqual([]);
  });
});
