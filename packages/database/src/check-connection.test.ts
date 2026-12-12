import { describe, expect, it } from 'vitest';
import { checkConnection } from './check-connection.ts';

describe('checkConnection', () => {
  it('returns true when the query succeeds', async () => {
    await expect(checkConnection({ query: () => Promise.resolve({}) })).resolves.toBe(true);
  });

  it('returns false when the query fails', async () => {
    const db = { query: () => Promise.reject(new Error('connection refused')) };
    await expect(checkConnection(db)).resolves.toBe(false);
  });

  it('returns false when the query does not answer in time', async () => {
    const db = { query: () => new Promise<never>(() => undefined) };
    await expect(checkConnection(db, 20)).resolves.toBe(false);
  });
});
