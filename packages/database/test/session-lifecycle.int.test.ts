import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { findPublishedAdventure } from '../src/repositories/catalogue.ts';
import { findCommandReceipt, listSessionEvents } from '../src/repositories/events.ts';
import {
  PublicationConflictError,
  publishContentVersion,
  withdrawContentVersion,
  type CatalogueMetadata,
} from '../src/repositories/publications.ts';
import {
  applySessionTransition,
  createSession,
  findSessionContext,
  type NewSession,
} from '../src/repositories/sessions.ts';
import { adventureSessions } from '../src/schema/sessions.ts';
import { CHECKSUM, inOneHour, makeChild, makeParent, useTestDatabase } from './helpers.ts';

const { db } = useTestDatabase();

const metadata: CatalogueMetadata = {
  title: 'Test adventure',
  summary: 'A test entry.',
  parentPreview: 'Preview text for tests.',
  ageBands: ['4-5'],
  estimatedMinutes: 10,
  activityCategories: ['observation'],
  supervisionLevel: 'adult_nearby',
  setting: 'indoor',
  requiredMaterials: [],
};

const publish = (version = '1.0.0', checksum = CHECKSUM) =>
  publishContentVersion(db, {
    contentKey: 'test-pack',
    version,
    checksum,
    createdBy: 'test',
    catalogue: metadata,
  });

async function setUp() {
  const parent = await makeParent(db);
  const child = await makeChild(db, parent.id);
  const { adventureId } = await publish();
  const start: NewSession = {
    userId: parent.id,
    childProfileId: child.id,
    adventureId,
    contentVersion: '1.0.0',
    currentNodeKey: 'start',
    state: {},
    expiresAt: inOneHour(),
    event: { eventType: 'session.started' },
  };
  return { parent, child, adventureId, start };
}

async function expireNow(sessionId: string) {
  await db
    .update(adventureSessions)
    .set({ expiresAt: sql`started_at + interval '1 millisecond'` })
    .where(eq(adventureSessions.id, sessionId));
}

describe('content publications', () => {
  it('publishes a version and lists it in the catalogue', async () => {
    const { adventureId } = await publish();
    await expect(findPublishedAdventure(db, adventureId)).resolves.toMatchObject({
      contentKey: 'test-pack',
      publishedVersion: '1.0.0',
      title: 'Test adventure',
    });
    // Republishing identical content is harmless.
    await expect(publish()).resolves.toEqual({ adventureId });
  });

  it('never lets a published version change', async () => {
    await publish();
    await expect(publish('1.0.0', 'b'.repeat(64))).rejects.toThrow(PublicationConflictError);
  });

  it('withdraws a version from the catalogue and blocks new sessions', async () => {
    const { start } = await setUp();
    await expect(
      withdrawContentVersion(db, { contentKey: 'test-pack', version: '1.0.0' }),
    ).resolves.toBe(true);
    await expect(findPublishedAdventure(db, start.adventureId)).resolves.toBeUndefined();
    await expect(createSession(db, start)).resolves.toEqual({
      ok: false,
      reason: 'adventure_unavailable',
    });
    await expect(publish()).rejects.toThrow(/withdrawn/);
  });
});

describe('session lifecycle', () => {
  it('returns the open session instead of starting a second one', async () => {
    const { start } = await setUp();
    const first = await createSession(db, start);
    if (!first.ok) throw new Error(first.reason);
    await expect(createSession(db, start)).resolves.toMatchObject({
      ok: false,
      reason: 'already_open',
      session: { id: first.session.id },
    });
  });

  it('starts only one session when two starts race', async () => {
    const { start } = await setUp();
    const results = await Promise.all([createSession(db, start), createSession(db, start)]);
    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok)).toMatchObject([{ reason: 'already_open' }]);
  });

  it('starts a new session once the previous one has ended', async () => {
    const { parent, start } = await setUp();
    const first = await createSession(db, start);
    if (!first.ok) throw new Error(first.reason);
    await applySessionTransition(db, {
      userId: parent.id,
      sessionId: first.session.id,
      expectedVersion: 1,
      next: { currentNodeKey: 'start', state: {}, status: 'abandoned' },
      event: { eventType: 'session.stopped' },
    });
    await expect(createSession(db, start)).resolves.toMatchObject({ ok: true });
  });

  it('expires an overdue session when it is read, and then allows a new start', async () => {
    const { parent, start } = await setUp();
    const first = await createSession(db, start);
    if (!first.ok) throw new Error(first.reason);
    await expireNow(first.session.id);

    const context = await findSessionContext(db, {
      userId: parent.id,
      sessionId: first.session.id,
    });
    expect(context?.session).toMatchObject({ status: 'expired', sessionVersion: 2 });
    const events = await listSessionEvents(db, {
      userId: parent.id,
      sessionId: first.session.id,
    });
    expect(events.map(({ eventType }) => eventType)).toEqual([
      'session.started',
      'session.expired',
    ]);
    await expect(createSession(db, start)).resolves.toMatchObject({ ok: true });
  });

  it('expires an overdue session before deciding whether one is open', async () => {
    const { start } = await setUp();
    const first = await createSession(db, start);
    if (!first.ok) throw new Error(first.reason);
    await expireNow(first.session.id);
    const second = await createSession(db, start);
    expect(second).toMatchObject({ ok: true });
    expect(second.ok && second.session.id).not.toBe(first.session.id);
  });

  it('extends the expiry with each step', async () => {
    const { parent, start } = await setUp();
    const created = await createSession(db, start);
    if (!created.ok) throw new Error(created.reason);
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const result = await applySessionTransition(db, {
      userId: parent.id,
      sessionId: created.session.id,
      expectedVersion: 1,
      next: { currentNodeKey: 'next', state: {}, status: 'active', expiresAt: later },
      event: { eventType: 'step.continued' },
    });
    expect(result.ok && result.session.expiresAt.getTime()).toBe(later.getTime());
  });

  it('returns the pack identity and publication with the session', async () => {
    const { parent, start } = await setUp();
    const created = await createSession(db, start);
    if (!created.ok) throw new Error(created.reason);
    await expect(
      findSessionContext(db, { userId: parent.id, sessionId: created.session.id }),
    ).resolves.toMatchObject({
      contentKey: 'test-pack',
      publication: { status: 'published', checksum: CHECKSUM },
      session: { contentVersion: '1.0.0' },
    });
    const stranger = await makeParent(db, 'stranger');
    await expect(
      findSessionContext(db, { userId: stranger.id, sessionId: created.session.id }),
    ).resolves.toBeUndefined();
  });

  it('records command retry keys and refuses to reuse one in the same session', async () => {
    const { parent, start } = await setUp();
    const created = await createSession(db, start);
    if (!created.ok) throw new Error(created.reason);
    const key = 'retry-key-0000000001';
    const hash = 'c'.repeat(64);
    const transition = (expectedVersion: number) =>
      applySessionTransition(db, {
        userId: parent.id,
        sessionId: created.session.id,
        expectedVersion,
        next: { currentNodeKey: 'next', state: {}, status: 'active' },
        event: { eventType: 'step.continued', idempotencyKey: key, commandHash: hash },
      });

    await expect(transition(1)).resolves.toMatchObject({ ok: true });
    await expect(
      findCommandReceipt(db, { sessionId: created.session.id, idempotencyKey: key }),
    ).resolves.toEqual({ commandHash: hash, sequence: 2 });
    await expect(transition(2)).rejects.toThrow();
    await expect(
      listSessionEvents(db, { userId: parent.id, sessionId: created.session.id }),
    ).resolves.toHaveLength(2);
  });
});
