import { afterAll, describe, expect, it } from 'vitest';
import { checkConnection } from './check-connection.ts';
import { createPool } from './pool.ts';
import { requireTestDatabaseUrl } from '../../../vitest.shared.ts';

describe('checkConnection against PostgreSQL', () => {
  const pool = createPool({ connectionString: requireTestDatabaseUrl(), max: 1 });
  afterAll(() => pool.end());

  it('reaches the test database', async () => {
    await expect(checkConnection(pool)).resolves.toBe(true);
  });

  it('reports false for an unreachable database without throwing', async () => {
    const unreachable = createPool({
      connectionString: 'postgres://nobody:nothing@127.0.0.1:1/none',
      connectionTimeoutMs: 500,
    });
    try {
      await expect(checkConnection(unreachable)).resolves.toBe(false);
    } finally {
      await unreachable.end();
    }
  });
});
