import {
  apiErrorResponseSchema,
  livenessResponseSchema,
  readinessResponseSchema,
} from '@adventure-buddy/contracts';
import type { FastifyInstance } from 'fastify';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { testAppOptions, WEB_ORIGIN } from './support.ts';

let app: FastifyInstance | undefined;

async function appWith(checkDatabase: () => Promise<boolean>): Promise<FastifyInstance> {
  app = await buildApp(testAppOptions({ checkDatabase }));
  return app;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

describe('GET /api/v1/health/live', () => {
  it('returns ok without touching the database', async () => {
    let called = false;
    const server = await appWith(() => {
      called = true;
      return Promise.resolve(false);
    });
    const response = await server.inject({ method: 'GET', url: '/api/v1/health/live' });
    expect(response.statusCode).toBe(200);
    expect(livenessResponseSchema.parse(response.json())).toEqual({ status: 'ok' });
    expect(called).toBe(false);
  });
});

describe('GET /api/v1/health/ready', () => {
  it('is ready when the database is reachable', async () => {
    const server = await appWith(() => Promise.resolve(true));
    const response = await server.inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(response.statusCode).toBe(200);
    expect(readinessResponseSchema.parse(response.json())).toEqual({
      status: 'ready',
      checks: { database: 'ok' },
    });
  });

  it('returns 503 when the database is unreachable', async () => {
    const server = await appWith(() => Promise.resolve(false));
    const response = await server.inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(response.statusCode).toBe(503);
    expect(response.json()).toEqual({ status: 'not_ready', checks: { database: 'unavailable' } });
  });

  it('returns 503 without leaking details when the check throws', async () => {
    const server = await appWith(() => Promise.reject(new Error('ECONNREFUSED 10.0.0.5:5432')));
    const response = await server.inject({ method: 'GET', url: '/api/v1/health/ready' });
    expect(response.statusCode).toBe(503);
    expect(response.body).not.toContain('ECONNREFUSED');
  });
});

describe('response hardening', () => {
  it('marks every response as non-cacheable and sets a locked-down CSP', async () => {
    const server = await appWith(() => Promise.resolve(true));
    const response = await server.inject({ method: 'GET', url: '/api/v1/health/live' });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['content-security-policy']).toContain("default-src 'none'");
    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['x-powered-by']).toBeUndefined();
  });

  it('returns a JSON 404 for unknown routes', async () => {
    const server = await appWith(() => Promise.resolve(true));
    const response = await server.inject({ method: 'GET', url: '/api/v1/nope' });
    expect(response.statusCode).toBe(404);
    expect(apiErrorResponseSchema.parse(response.json()).error.code).toBe('not_found');
    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('rejects malformed JSON with a generic error', async () => {
    const server = await appWith(() => Promise.resolve(true));
    server.post('/api/v1/echo', () => ({ ok: true }));
    const response = await server.inject({
      method: 'POST',
      url: '/api/v1/echo',
      headers: { 'content-type': 'application/json', origin: WEB_ORIGIN },
      payload: '{"broken":',
    });
    expect(response.statusCode).toBe(400);
    expect(response.json()).toEqual({
      error: { code: 'bad_request', message: 'The request could not be processed.' },
    });
  });

  it('hides internal error messages', async () => {
    const server = await appWith(() => Promise.resolve(true));
    server.get('/api/v1/boom', () => {
      throw new Error('internal secret detail');
    });
    const response = await server.inject({ method: 'GET', url: '/api/v1/boom' });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('secret');
  });
});
