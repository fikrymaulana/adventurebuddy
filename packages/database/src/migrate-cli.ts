/**
 * Applies committed migrations to the database named by DATABASE_URL.
 * Usage: pnpm db:migrate. The API never migrates on start-up.
 */
import { runMigrations } from './migrate.ts';
import { createPool } from './pool.ts';

const connectionString = process.env.DATABASE_URL?.trim();
if (!connectionString) {
  console.error('DATABASE_URL is not set. Copy .env.example to .env or set it in the environment.');
  process.exit(1);
}

const pool = createPool({ connectionString, max: 1, applicationName: 'adventure-buddy-migrate' });
try {
  await runMigrations(pool);
  console.log('Migrations applied.');
} catch (error) {
  // Print the database's message only: never the connection string.
  console.error('Migration failed:', error instanceof Error ? error.message : 'unknown error');
  process.exitCode = 1;
} finally {
  await pool.end();
}
