import { createPool, runMigrations } from '@adventure-buddy/database';
import { requireTestDatabaseUrl } from '../../../vitest.shared.ts';

/** Brings the `_test` database up to the latest migration. Never drops anything. */
export default async function setup(): Promise<void> {
  const pool = createPool({ connectionString: requireTestDatabaseUrl(), max: 1 });
  try {
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
}
