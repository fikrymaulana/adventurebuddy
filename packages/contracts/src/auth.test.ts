import { describe, expect, it } from 'vitest';
import { currentUserResponseSchema, loginRequestSchema, registerRequestSchema } from './auth.ts';

describe('auth contracts', () => {
  it('normalises the email and keeps the password as typed', () => {
    expect(
      registerRequestSchema.parse({ email: '  Parent@Example.TEST ', password: ' long enough ' }),
    ).toEqual({ email: 'parent@example.test', password: ' long enough ' });
  });

  it.each([
    ['short password', { email: 'a@example.test', password: 'short' }],
    ['long password', { email: 'a@example.test', password: 'x'.repeat(129) }],
    ['invalid email', { email: 'not-an-email', password: 'long enough pw' }],
    ['extra field', { email: 'a@example.test', password: 'long enough pw', isAdmin: true }],
  ])('rejects registration with %s', (_label, body) => {
    expect(registerRequestSchema.safeParse(body).success).toBe(false);
  });

  it('accepts a short password at login so the policy is not revealed', () => {
    expect(loginRequestSchema.safeParse({ email: 'a@example.test', password: 'x' }).success).toBe(
      true,
    );
  });

  it('never allows a credential in the current-user response', () => {
    const user = {
      id: '01930000-0000-7000-8000-000000000001',
      email: 'a@example.test',
      createdAt: '2026-12-17T10:00:00.000Z',
    };
    expect(currentUserResponseSchema.parse(user)).toEqual(user);
    expect(currentUserResponseSchema.safeParse({ ...user, passwordHash: 'x' }).success).toBe(false);
  });
});
