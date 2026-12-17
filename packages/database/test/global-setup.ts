import { requireTestDatabaseUrl } from '../../../vitest.shared.ts';
import { runMigrations } from '../src/migrate.ts';
import { createPool } from '../src/pool.ts';

/**
 * Rebuilds the test database from empty and applies every migration once per run, which also
 * proves the migrations apply cleanly. `requireTestDatabaseUrl` refuses any database whose name
 * does not end in `_test`.
 */
export default async function setup(): Promise<void> {
  const pool = createPool({ connectionString: requireTestDatabaseUrl(), max: 1 });
  try {
    await pool.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await pool.query('DROP SCHEMA IF EXISTS public CASCADE');
    await pool.query('CREATE SCHEMA public');
    await runMigrations(pool);
  } finally {
    await pool.end();
  }
}
