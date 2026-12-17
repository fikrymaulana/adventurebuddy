import { apiErrorResponseSchema, currentUserResponseSchema } from '@adventure-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { COOKIE, PASSWORD, sessionToken, useApi } from './integration.ts';

const client = useApi();
const { send, register } = client;

const me = (token?: string) => send({ method: 'GET', url: '/api/v1/auth/me', token });
const login = (email: string, password = PASSWORD) =>
  send({ method: 'POST', url: '/api/v1/auth/login', payload: { email, password } });
const errorCode = (body: string) => apiErrorResponseSchema.parse(JSON.parse(body)).error.code;

describe('registration and login', () => {
  it('registers, sets a hardened session cookie and signs the parent in', async () => {
    const response = await send({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: ' New.Parent@Example.TEST ', password: PASSWORD },
    });
    expect(response.statusCode).toBe(201);
    expect(currentUserResponseSchema.parse(response.json()).email).toBe('new.parent@example.test');

    const cookie = response.cookies.find((c) => c.name === COOKIE);
    expect(cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', path: '/' });
    expect(cookie?.maxAge).toBe(30 * 24 * 60 * 60);

    const current = await me(sessionToken(response));
    expect(current.statusCode).toBe(200);
    expect(current.json()).toMatchObject({ email: 'new.parent@example.test' });
  });

  it('refuses a second account for the same email, whatever its case', async () => {
    await register('parent@example.test');
    const response = await send({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { email: 'PARENT@example.test', password: PASSWORD },
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response.body)).toBe('email_taken');
  });

  it('gives the same answer for an unknown email and a wrong password', async () => {
    await register('parent@example.test');
    const unknown = await login('nobody@example.test');
    const wrong = await login('parent@example.test', 'wrong password!');
    expect(unknown.statusCode).toBe(401);
    expect(wrong.statusCode).toBe(401);
    expect(unknown.body).toBe(wrong.body);
    expect(errorCode(wrong.body)).toBe('invalid_credentials');
    expect(unknown.cookies).toEqual([]);
  });

  it('issues a new token at every login and ends the previous one', async () => {
    const first = await register('parent@example.test');
    const response = await send({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { email: 'parent@example.test', password: PASSWORD },
      token: first,
    });
    expect(response.statusCode).toBe(200);
    const second = sessionToken(response);
    expect(second).not.toBe(first);
    expect((await me(first)).statusCode).toBe(401);
    expect((await me(second)).statusCode).toBe(200);
  });

  it('never returns the password hash', async () => {
    const token = await register('parent@example.test');
    const responses = [await me(token), await login('parent@example.test')];
    for (const response of responses) {
      expect(response.body).not.toMatch(/argon2|password/i);
    }
  });
});

describe('sessions', () => {
  it('rejects requests without a valid session', async () => {
    expect((await me()).statusCode).toBe(401);
    expect((await me('x'.repeat(43))).statusCode).toBe(401);
    expect(errorCode((await me('not-a-token')).body)).toBe('unauthenticated');
  });

  it('logs out by revoking the session and clearing the cookie', async () => {
    const token = await register('parent@example.test');
    const response = await send({ method: 'POST', url: '/api/v1/auth/logout', token });
    expect(response.statusCode).toBe(204);
    const cleared = response.cookies.find((c) => c.name === COOKIE);
    expect(cleared?.value).toBe('');
    expect((await me(token)).statusCode).toBe(401);
  });
});

describe('cross-site request forgery defence', () => {
  it.each([
    ['no Origin header', {}],
    ['a foreign Origin', { origin: 'https://evil.example' }],
  ])('rejects a state-changing request with %s', async (_label, headers) => {
    const token = await register('parent@example.test');
    const response = await client.app().inject({
      method: 'POST',
      url: '/api/v1/auth/logout',
      headers: { cookie: `${COOKIE}=${token}`, ...headers },
    });
    expect(response.statusCode).toBe(403);
    expect(errorCode(response.body)).toBe('forbidden_origin');
    expect((await me(token)).statusCode).toBe(200);
  });

  it.each(['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data; boundary=x'])(
    'rejects a %s body, which an HTML form could send',
    async (contentType) => {
      const response = await send({
        method: 'POST',
        url: '/api/v1/auth/login',
        headers: { 'content-type': contentType },
        payload: 'email=parent@example.test&password=x',
      });
      expect(response.statusCode).toBe(415);
      expect(errorCode(response.body)).toBe('unsupported_media_type');
    },
  );
});

describe('password change', () => {
  it('requires the current password', async () => {
    const token = await register('parent@example.test');
    const response = await send({
      method: 'POST',
      url: '/api/v1/auth/password',
      token,
      payload: { currentPassword: 'wrong password!', newPassword: 'a brand new password' },
    });
    expect(response.statusCode).toBe(401);
    expect((await login('parent@example.test')).statusCode).toBe(200);
  });

  it('ends every other session and keeps the caller signed in', async () => {
    const token = await register('parent@example.test');
    const otherDevice = sessionToken(await login('parent@example.test'));
    const response = await send({
      method: 'POST',
      url: '/api/v1/auth/password',
      token,
      payload: { currentPassword: PASSWORD, newPassword: 'a brand new password' },
    });
    expect(response.statusCode).toBe(204);
    expect((await me(token)).statusCode).toBe(401);
    expect((await me(otherDevice)).statusCode).toBe(401);
    expect((await me(sessionToken(response))).statusCode).toBe(200);
    expect((await login('parent@example.test')).statusCode).toBe(401);
    expect((await login('parent@example.test', 'a brand new password')).statusCode).toBe(200);
  });
});

describe('account deletion', () => {
  it('requires the current password', async () => {
    const token = await register('parent@example.test');
    const response = await send({
      method: 'DELETE',
      url: '/api/v1/account',
      token,
      payload: { currentPassword: 'wrong password!' },
    });
    expect(response.statusCode).toBe(401);
    expect((await me(token)).statusCode).toBe(200);
  });

  it('signs the parent out everywhere and frees the email', async () => {
    const token = await register('parent@example.test');
    const otherDevice = sessionToken(await login('parent@example.test'));
    const response = await send({
      method: 'DELETE',
      url: '/api/v1/account',
      token,
      payload: { currentPassword: PASSWORD },
    });
    expect(response.statusCode).toBe(204);
    expect((await me(token)).statusCode).toBe(401);
    expect((await me(otherDevice)).statusCode).toBe(401);
    expect((await login('parent@example.test')).statusCode).toBe(401);
    await register('parent@example.test');
  });
});

describe('rate limits', () => {
  it('limits repeated login attempts for one email', async () => {
    await register('parent@example.test');
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 11; attempt++) {
      statuses.push((await login('parent@example.test', 'wrong password!')).statusCode);
    }
    expect(statuses.slice(0, 10).every((status) => status === 401)).toBe(true);
    const blocked = await login('parent@example.test');
    expect(blocked.statusCode).toBe(429);
    expect(errorCode(blocked.body)).toBe('rate_limited');
  });

  it('limits credential requests from one client address', async () => {
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 21; attempt++) {
      statuses.push((await login(`person-${String(attempt)}@example.test`)).statusCode);
    }
    expect(statuses.at(-1)).toBe(429);
    expect(statuses.slice(0, 20).every((status) => status === 401)).toBe(true);
  });
});
