import pg from 'pg';

export type DatabasePool = pg.Pool;

export interface CreatePoolOptions {
  connectionString: string;
  /** Maximum number of clients in the pool. */
  max?: number;
  /** Time to wait for a new connection before failing, in milliseconds. */
  connectionTimeoutMs?: number;
  /** Application name reported to PostgreSQL (visible in pg_stat_activity). */
  applicationName?: string;
}

export function createPool(options: CreatePoolOptions): DatabasePool {
  const pool = new pg.Pool({
    connectionString: options.connectionString,
    max: options.max ?? 10,
    connectionTimeoutMillis: options.connectionTimeoutMs ?? 5_000,
    application_name: options.applicationName ?? 'adventure-buddy',
  });
  // Idle client errors (e.g. the database restarting) must not crash the process.
  // Callers observe failures through queries and readiness checks instead.
  pool.on('error', () => undefined);
  return pool;
}
