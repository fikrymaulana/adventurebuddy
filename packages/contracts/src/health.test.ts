import { describe, expect, it } from 'vitest';
import { livenessResponseSchema, readinessResponseSchema } from './health.ts';

describe('health contracts', () => {
  it('accepts a valid readiness response', () => {
    const body = { status: 'ready', checks: { database: 'ok' } };
    expect(readinessResponseSchema.parse(body)).toEqual(body);
  });

  it('rejects readiness responses that leak extra fields', () => {
    const body = {
      status: 'not_ready',
      checks: { database: 'unavailable' },
      detail: 'ECONNREFUSED',
    };
    expect(readinessResponseSchema.safeParse(body).success).toBe(false);
  });

  it('rejects an unknown liveness status', () => {
    expect(livenessResponseSchema.safeParse({ status: 'maybe' }).success).toBe(false);
  });
});
