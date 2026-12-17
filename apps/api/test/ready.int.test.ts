import { checkConnection, createPool } from '@adventure-buddy/database';
import { afterAll, describe, expect, it } from 'vitest';
import { requireTestDatabaseUrl } from '../../../vitest.shared.ts';
import { buildApp } from '../src/app.ts';
import { testAppOptions } from './support.ts';

describe('readiness against PostgreSQL', () => {
  const pool = createPool({ connectionString: requireTestDatabaseUrl(), max: 1 });
  afterAll(() => pool.end());

  it('reports ready with a real database', async () => {
    const app = await buildApp(testAppOptions({ checkDatabase: () => checkConnection(pool) }));
    try {
      const response = await app.inject({ method: 'GET', url: '/api/v1/health/ready' });
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ status: 'ready', checks: { database: 'ok' } });
    } finally {
      await app.close();
    }
  });
});
