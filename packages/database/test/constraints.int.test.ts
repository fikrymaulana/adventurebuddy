import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { postgresError } from '../src/client.ts';
import { createSession } from '../src/repositories/sessions.ts';
import { createUser, softDeleteUser } from '../src/repositories/users.ts';
import { childProfiles } from '../src/schema/accounts.ts';
import { adventureCatalogue, contentPublications } from '../src/schema/content.ts';
import {
  adventureCompletions,
  adventureEvents,
  adventureSessions,
} from '../src/schema/sessions.ts';
import {
  CHECKSUM,
  inOneHour,
  makeChild,
  makeParent,
  makePublishedAdventure,
  useTestDatabase,
} from './helpers.ts';

const { db } = useTestDatabase();

/** Runs `action` and returns the PostgreSQL error code and constraint it failed with. */
async function violation(action: () => Promise<unknown>) {
  try {
    await action();
  } catch (error) {
    return postgresError(error);
  }
  throw new Error('expected a database error');
}

async function startSession(userId: string, childProfileId: string, adventureId: string) {
  const result = await createSession(db, {
    userId,
    childProfileId,
    adventureId,
    contentVersion: '1.0.0',
    currentNodeKey: 'start',
    state: {},
    expiresAt: inOneHour(),
    event: { eventType: 'session.started' },
  });
  if (!result.ok) throw new Error(result.reason);
  return result.session;
}

describe('users', () => {
  it('treats email addresses case-insensitively', async () => {
    await createUser(db, { email: 'Parent@Example.test', passwordHash: 'h' });
    await expect(
      createUser(db, { email: ' parent@example.TEST ', passwordHash: 'h' }),
    ).resolves.toEqual({ ok: false, reason: 'email_taken' });
  });

  it('rejects an email that bypasses normalisation', async () => {
    await expect(
      violation(() =>
        db.execute(sql`INSERT INTO users (email, password_hash) VALUES ('A@b.c', 'h')`),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint: 'users_email_normalised' });
  });

  it('allows an address to be registered again after the account is deleted', async () => {
    const first = await makeParent(db);
    await softDeleteUser(db, first.id);
    await expect(createUser(db, { email: first.email, passwordHash: 'h' })).resolves.toMatchObject({
      ok: true,
    });
  });
});

describe('child profiles', () => {
  it.each([
    ['empty nickname', { nickname: '' }, 'child_profiles_nickname_length'],
    ['untrimmed nickname', { nickname: ' Sky' }, 'child_profiles_nickname_length'],
    ['long nickname', { nickname: 'x'.repeat(31) }, 'child_profiles_nickname_length'],
  ])('rejects %s', async (_label, values, constraint) => {
    const parent = await makeParent(db);
    await expect(
      violation(() =>
        db.insert(childProfiles).values({ userId: parent.id, ageBand: '4-5', ...values }),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint });
  });

  it('rejects an unknown age band', async () => {
    const parent = await makeParent(db);
    await expect(
      violation(() =>
        db.execute(
          sql`INSERT INTO child_profiles (user_id, nickname, age_band) VALUES (${parent.id}, 'Sky', '12')`,
        ),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint: 'child_profiles_age_band' });
  });

  it('rejects non-object preferences', async () => {
    const parent = await makeParent(db);
    await expect(
      violation(() =>
        db.execute(
          sql`INSERT INTO child_profiles (user_id, nickname, age_band, preferences) VALUES (${parent.id}, 'Sky', '4-5', '[]')`,
        ),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint: 'child_profiles_preferences_object' });
  });

  it('rejects a profile for a parent that does not exist', async () => {
    await expect(
      violation(() =>
        db.insert(childProfiles).values({
          userId: '01930000-0000-7000-8000-000000000000',
          nickname: 'Sky',
          ageBand: '4-5',
        }),
      ),
    ).resolves.toMatchObject({ code: '23503' });
  });
});

describe('catalogue and publications', () => {
  it('requires a published entry to point at a recorded publication', async () => {
    await expect(
      violation(() =>
        db.insert(adventureCatalogue).values({
          contentKey: 'missing-pack',
          publishedVersion: '1.0.0',
          status: 'published',
          title: 'T',
          summary: 'S',
          parentPreview: 'P',
          ageBands: ['4-5'],
          estimatedMinutes: 5,
          supervisionLevel: 'adult_nearby',
          setting: 'indoor',
        }),
      ),
    ).resolves.toMatchObject({ code: '23503', constraint: 'adventure_catalogue_publication_fk' });
  });

  it('requires a version before an entry can be published', async () => {
    await expect(
      violation(() =>
        db.insert(adventureCatalogue).values({
          contentKey: 'unversioned',
          status: 'published',
          title: 'T',
          summary: 'S',
          parentPreview: 'P',
          ageBands: ['4-5'],
          estimatedMinutes: 5,
          supervisionLevel: 'adult_nearby',
          setting: 'indoor',
        }),
      ),
    ).resolves.toMatchObject({
      code: '23514',
      constraint: 'adventure_catalogue_published_version',
    });
  });

  it('rejects unknown age bands in the catalogue', async () => {
    await expect(
      violation(() =>
        db.execute(sql`
          INSERT INTO adventure_catalogue
            (content_key, title, summary, parent_preview, age_bands, estimated_minutes, supervision_level, setting)
          VALUES ('pack', 'T', 'S', 'P', ARRAY['4-5', '99'], 5, 'adult_nearby', 'indoor')`),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint: 'adventure_catalogue_age_bands' });
  });

  it('rejects a duplicate pack version and a malformed checksum', async () => {
    await makePublishedAdventure(db, 'pack');
    await expect(
      violation(() =>
        db.insert(contentPublications).values({
          contentKey: 'pack',
          version: '1.0.0',
          checksum: CHECKSUM,
          createdBy: 'test',
        }),
      ),
    ).resolves.toMatchObject({
      code: '23505',
      constraint: 'content_publications_content_key_version_key',
    });
    await expect(
      violation(() =>
        db.insert(contentPublications).values({
          contentKey: 'pack',
          version: '1.0.1',
          checksum: 'not-a-checksum',
          createdBy: 'test',
        }),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint: 'content_publications_checksum_sha256' });
  });
});

describe('sessions, events and completions', () => {
  it('rejects a session whose child belongs to another parent', async () => {
    const owner = await makeParent(db, 'owner');
    const other = await makeParent(db, 'other');
    const child = await makeChild(db, owner.id);
    const adventure = await makePublishedAdventure(db);
    await expect(
      violation(() =>
        db.insert(adventureSessions).values({
          userId: other.id,
          childProfileId: child.id,
          adventureId: adventure.id,
          contentVersion: '1.0.0',
          currentNodeKey: 'start',
          expiresAt: inOneHour(),
        }),
      ),
    ).resolves.toMatchObject({
      code: '23503',
      constraint: 'adventure_sessions_child_profile_owner_fk',
    });
  });

  it('requires completed_at exactly when a session is completed', async () => {
    const parent = await makeParent(db);
    const child = await makeChild(db, parent.id);
    const adventure = await makePublishedAdventure(db);
    const session = await startSession(parent.id, child.id, adventure.id);
    await expect(
      violation(() =>
        db.execute(
          sql`UPDATE adventure_sessions SET status = 'completed' WHERE id = ${session.id}`,
        ),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint: 'adventure_sessions_completed_at' });
  });

  it('rejects a duplicate event sequence for a session', async () => {
    const parent = await makeParent(db);
    const child = await makeChild(db, parent.id);
    const adventure = await makePublishedAdventure(db);
    const session = await startSession(parent.id, child.id, adventure.id);
    await expect(
      violation(() =>
        db.insert(adventureEvents).values({ sessionId: session.id, sequence: 1, eventType: 'x' }),
      ),
    ).resolves.toMatchObject({
      code: '23505',
      constraint: 'adventure_events_session_sequence_key',
    });
  });

  it('rejects oversized event metadata', async () => {
    const parent = await makeParent(db);
    const child = await makeChild(db, parent.id);
    const adventure = await makePublishedAdventure(db);
    const session = await startSession(parent.id, child.id, adventure.id);
    await expect(
      violation(() =>
        db.insert(adventureEvents).values({
          sessionId: session.id,
          sequence: 2,
          eventType: 'x',
          metadata: { blob: 'x'.repeat(3000) },
        }),
      ),
    ).resolves.toMatchObject({ code: '23514', constraint: 'adventure_events_metadata_size' });
  });

  it("rejects a completion that does not match its session's child", async () => {
    const parent = await makeParent(db);
    const child = await makeChild(db, parent.id);
    const sibling = await makeChild(db, parent.id, 'Rain');
    const adventure = await makePublishedAdventure(db);
    const session = await startSession(parent.id, child.id, adventure.id);
    await expect(
      violation(() =>
        db.insert(adventureCompletions).values({
          sessionId: session.id,
          childProfileId: sibling.id,
          adventureId: adventure.id,
        }),
      ),
    ).resolves.toMatchObject({ code: '23503', constraint: 'adventure_completions_session_fk' });
  });
});
