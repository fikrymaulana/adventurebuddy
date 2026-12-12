import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config.ts';

const validUrl = 'postgres://user:s3cret-value@127.0.0.1:5432/db';

describe('loadConfig', () => {
  it('applies defaults', () => {
    expect(loadConfig({ DATABASE_URL: validUrl })).toEqual({
      env: 'development',
      host: '127.0.0.1',
      port: 3000,
      logLevel: 'info',
      databaseUrl: validUrl,
    });
  });

  it('coerces the port from a string', () => {
    expect(loadConfig({ DATABASE_URL: validUrl, API_PORT: '4100' }).port).toBe(4100);
  });

  it('rejects a missing DATABASE_URL', () => {
    expect(() => loadConfig({})).toThrow(ConfigError);
  });

  it.each(['70000', '0', 'abc'])('rejects invalid port %s', (port) => {
    expect(() => loadConfig({ DATABASE_URL: validUrl, API_PORT: port })).toThrow(/API_PORT/);
  });

  it('rejects non-postgres URLs', () => {
    expect(() => loadConfig({ DATABASE_URL: 'https://example.test/db' })).toThrow(/DATABASE_URL/);
  });

  it('never echoes supplied values in error messages', () => {
    try {
      loadConfig({ DATABASE_URL: 'mysql://user:s3cret-value@host/db', NODE_ENV: 'staging-s3cret' });
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect(String(error)).not.toContain('s3cret');
    }
  });
});
