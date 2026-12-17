import { afterAll, beforeEach } from 'vitest';
import { requireTestDatabaseUrl } from '../../../vitest.shared.ts';
import { createDatabase, type Database } from '../src/client.ts';
import { createPool, type DatabasePool } from '../src/pool.ts';
import { createChildProfile } from '../src/repositories/child-profiles.ts';
import { createUser } from '../src/repositories/users.ts';
import { adventureCatalogue, contentPublications } from '../src/schema/content.ts';

const TABLES = [
  'adventure_completions',
  'adventure_events',
  'adventure_sessions',
  'adventure_catalogue',
  'content_publications',
  'auth_sessions',
  'child_profiles',
  'users',
];

/** Opens a pool for one test file and empties every table before each test. */
export function useTestDatabase(): { pool: DatabasePool; db: Database } {
  const pool = createPool({ connectionString: requireTestDatabaseUrl(), max: 2 });
  const db = createDatabase(pool);
  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
  });
  afterAll(() => pool.end());
  return { pool, db };
}

let counter = 0;

export async function makeParent(db: Database, label = 'parent') {
  counter += 1;
  const result = await createUser(db, {
    email: `${label}-${String(counter)}@example.test`,
    passwordHash: 'not-a-real-hash',
  });
  if (!result.ok) throw new Error('could not create test parent');
  return result.user;
}

export function makeChild(db: Database, userId: string, nickname = 'Sky') {
  return createChildProfile(db, { userId, nickname, ageBand: '4-5' });
}

export const CHECKSUM = 'a'.repeat(64);

/** A published demo-style catalogue entry. Generic test data, not product content. */
export async function makePublishedAdventure(db: Database, contentKey = 'test-adventure') {
  await db.insert(contentPublications).values({
    contentKey,
    version: '1.0.0',
    status: 'published',
    publishedAt: new Date(),
    checksum: CHECKSUM,
    createdBy: 'test',
  });
  const [adventure] = await db
    .insert(adventureCatalogue)
    .values({
      contentKey,
      publishedVersion: '1.0.0',
      status: 'published',
      title: 'Test adventure',
      summary: 'A test entry.',
      parentPreview: 'Preview text for tests.',
      ageBands: ['4-5'],
      estimatedMinutes: 10,
      supervisionLevel: 'adult_nearby',
      setting: 'indoor',
    })
    .returning();
  if (!adventure) throw new Error('could not create test adventure');
  return adventure;
}

export const inOneHour = () => new Date(Date.now() + 60 * 60 * 1000);
