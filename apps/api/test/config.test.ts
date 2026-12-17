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
      webOrigins: [
        'http://127.0.0.1:5173',
        'http://localhost:5173',
        'http://127.0.0.1:4173',
        'http://localhost:4173',
      ],
      trustProxy: false,
      content: {
        source: 'directory',
        root: expect.stringMatching(/examples\/demo-content$/) as unknown,
      },
      secureCookies: false,
    });
  });

  it('requires WEB_ORIGIN and uses secure cookies in production', () => {
    expect(() => loadConfig({ DATABASE_URL: validUrl, NODE_ENV: 'production' })).toThrow(
      /WEB_ORIGIN/,
    );
    const config = loadConfig({
      DATABASE_URL: validUrl,
      NODE_ENV: 'production',
      WEB_ORIGIN: 'https://app.example.test, https://www.example.test',
      TRUST_PROXY: 'true',
      CONTENT_ROOT: '/srv/content',
    });
    expect(config.content).toEqual({ source: 'directory', root: '/srv/content' });
    expect(config.webOrigins).toEqual(['https://app.example.test', 'https://www.example.test']);
    expect(config.secureCookies).toBe(true);
    expect(config.trustProxy).toBe(true);
  });

  it.each(['https://app.example.test/path', 'ftp://app.example.test', 'not a url'])(
    'rejects WEB_ORIGIN %s',
    (origin) => {
      expect(() => loadConfig({ DATABASE_URL: validUrl, WEB_ORIGIN: origin })).toThrow(
        /WEB_ORIGIN/,
      );
    },
  );

  it('requires CONTENT_ROOT in production, so the demo content is never served there', () => {
    expect(() =>
      loadConfig({
        DATABASE_URL: validUrl,
        NODE_ENV: 'production',
        WEB_ORIGIN: 'https://app.example.test',
      }),
    ).toThrow(/CONTENT_ROOT/);
  });

  it('configures S3 content and requires its bucket and region', () => {
    expect(() => loadConfig({ DATABASE_URL: validUrl, CONTENT_SOURCE: 's3' })).toThrow(
      /CONTENT_BUCKET[\s\S]*S3_REGION/,
    );
    expect(
      loadConfig({
        DATABASE_URL: validUrl,
        CONTENT_SOURCE: 's3',
        CONTENT_BUCKET: 'content',
        CONTENT_PREFIX: 'packs/',
        S3_REGION: 'eu-west-1',
      }).content,
    ).toEqual({ source: 's3', bucket: 'content', prefix: 'packs/', region: 'eu-west-1' });
    expect(() =>
      loadConfig({
        DATABASE_URL: validUrl,
        CONTENT_SOURCE: 's3',
        CONTENT_BUCKET: 'content',
        CONTENT_PREFIX: 'packs',
        S3_REGION: 'eu-west-1',
      }),
    ).toThrow(/CONTENT_PREFIX/);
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
