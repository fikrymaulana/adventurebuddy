import { createDatabase, createPool } from '@adventure-buddy/database';
import type { BuildAppOptions } from '../src/app.ts';

export const WEB_ORIGIN = 'http://127.0.0.1:5173';

/**
 * For unit tests that never reach a repository (health, hardening, origin checks). The pool
 * points at a closed port and connects lazily, so any accidental query fails instead of touching
 * a real database.
 */
const unusedDatabase = createDatabase(
  createPool({
    connectionString: 'postgres://unused@127.0.0.1:1/unused',
    connectionTimeoutMs: 100,
  }),
);

export function testAppOptions(overrides: Partial<BuildAppOptions> = {}): BuildAppOptions {
  return {
    logger: false,
    checkDatabase: () => Promise.resolve(true),
    db: unusedDatabase,
    webOrigins: [WEB_ORIGIN],
    secureCookies: false,
    ...overrides,
  };
}
