import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { DatabasePool } from './pool.ts';

export type Database = NodePgDatabase;

/** A transaction handle, accepted wherever a query must join an enclosing transaction. */
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

export function createDatabase(pool: DatabasePool): Database {
  return drizzle({ client: pool });
}

/**
 * Returns the PostgreSQL error code (e.g. `23505` for a unique violation) and constraint name from
 * an error thrown by a query. Drizzle wraps driver errors, so the `cause` chain is searched.
 */
export function postgresError(error: unknown): { code: string; constraint?: string } | undefined {
  let current: unknown = error;
  for (let depth = 0; depth < 5 && typeof current === 'object' && current !== null; depth++) {
    if (
      'code' in current &&
      typeof current.code === 'string' &&
      /^[0-9A-Z]{5}$/.test(current.code)
    ) {
      const constraint =
        'constraint' in current && typeof current.constraint === 'string'
          ? current.constraint
          : undefined;
      return constraint === undefined ? { code: current.code } : { code: current.code, constraint };
    }
    current = 'cause' in current ? current.cause : undefined;
  }
  return undefined;
}

export const PG_UNIQUE_VIOLATION = '23505';
