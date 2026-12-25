import { createDatabase, createPool, type Database } from '@adventure-buddy/database';
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify';
import { afterAll, afterEach, beforeEach, expect } from 'vitest';
import { requireTestDatabaseUrl } from '../../../vitest.shared.ts';
import { buildApp, type BuildAppOptions } from '../src/app.ts';
import { testAppOptions, WEB_ORIGIN } from './support.ts';

const TABLES = [
  'guest_sessions',
  'adventure_completions',
  'adventure_events',
  'adventure_sessions',
  'adventure_catalogue',
  'content_publications',
  'auth_sessions',
  'child_profiles',
  'users',
];

export const COOKIE = 'ab_session';
export const PASSWORD = 'correct horse battery';

export interface TestClient {
  app: () => FastifyInstance;
  /** The test database, for seeding through repositories. */
  db: Database;
  /** Plain SQL against the test database, for checking what was stored. */
  query: <Row extends Record<string, unknown>>(text: string, values?: unknown[]) => Promise<Row[]>;
  /** Sends a request as the browser app would: JSON, same origin, optional session cookie. */
  send: (
    options: InjectOptions & { token?: string | undefined },
  ) => Promise<LightMyRequestResponse>;
  /** Registers a parent and returns their session token. */
  register: (email: string, password?: string) => Promise<string>;
}

/** A real API on the `_test` database, rebuilt (with empty tables) for every test. */
export function useApi(overrides: Partial<BuildAppOptions> = {}): TestClient {
  const pool = createPool({ connectionString: requireTestDatabaseUrl(), max: 4 });
  const db = createDatabase(pool);
  let app: FastifyInstance | undefined;

  beforeEach(async () => {
    await pool.query(`TRUNCATE ${TABLES.join(', ')} RESTART IDENTITY CASCADE`);
    app = await buildApp(testAppOptions({ db, ...overrides }));
  });
  afterEach(async () => {
    await app?.close();
    app = undefined;
  });
  afterAll(() => pool.end());

  const current = () => {
    if (!app) throw new Error('app not built');
    return app;
  };

  const send: TestClient['send'] = ({ token, headers, ...options }) =>
    current().inject({
      ...options,
      headers: {
        origin: WEB_ORIGIN,
        ...(token === undefined ? {} : { cookie: `${COOKIE}=${token}` }),
        ...headers,
      },
    });

  return {
    app: current,
    db,
    async query<Row extends Record<string, unknown>>(text: string, values: unknown[] = []) {
      const result = await pool.query<Row>(text, values);
      return result.rows;
    },
    send,
    async register(email, password = PASSWORD) {
      const response = await send({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email, password },
      });
      expect(response.statusCode).toBe(201);
      return sessionToken(response);
    },
  };
}

/** The session token set by a response; fails the test if there is none. */
export function sessionToken(response: LightMyRequestResponse): string {
  const cookie = response.cookies.find((c) => c.name === COOKIE);
  if (!cookie?.value) throw new Error('response set no session cookie');
  return cookie.value;
}
