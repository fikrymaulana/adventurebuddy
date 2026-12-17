import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './client.ts';
import type { DatabasePool } from './pool.ts';

/** Committed SQL migrations. Resolves the same from `src/` (development) and `dist/` (build). */
export const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));

/** Applies any migrations not yet recorded in the database. Never drops or resets anything. */
export async function runMigrations(pool: DatabasePool): Promise<void> {
  await migrate(createDatabase(pool), { migrationsFolder });
}
