import { sql, type SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';

/*
 * Allowed values for constrained text columns. Text plus a CHECK constraint (rather than a
 * PostgreSQL enum type) so values can be added or retired with an ordinary migration.
 * The lists that also appear in API contracts are kept identical by `schema.test.ts`.
 */

export const AGE_BANDS = ['4-5', '6-8'] as const;
export const SUPERVISION_LEVELS = ['adult_nearby', 'adult_participates'] as const;
export const ADVENTURE_SETTINGS = ['indoor', 'outdoor', 'either'] as const;
export const CATALOGUE_STATUSES = ['draft', 'published', 'withdrawn'] as const;
export const PUBLICATION_STATUSES = ['draft', 'published', 'withdrawn'] as const;
export const SESSION_STATUSES = ['active', 'paused', 'completed', 'abandoned', 'expired'] as const;

/** Statuses in which a session can still change. */
export const OPEN_SESSION_STATUSES = ['active', 'paused'] as const;

/** Lower-case key format shared by content keys, categories, event types and reward keys. */
export const KEY_PATTERN = '^[a-z0-9]+([-_.][a-z0-9]+)*$';

/** `column IN ('a', 'b')` for a CHECK constraint. Values are compile-time constants. */
export function oneOf(column: AnyPgColumn, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} IN (${sql.raw(list)})`;
}

/** `column <@ ARRAY['a', 'b']` for a CHECK constraint on a text[] column. */
export function allOf(column: AnyPgColumn, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value.replaceAll("'", "''")}'`).join(', ');
  return sql`${column} <@ ARRAY[${sql.raw(list)}]::text[]`;
}
