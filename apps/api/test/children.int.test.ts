import { apiErrorResponseSchema, childProfileResponseSchema } from '@adventure-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { MAX_CHILD_PROFILES } from '../src/routes/children.ts';
import { useApi } from './integration.ts';

const { send, register } = useApi();

const errorCode = (body: string) => apiErrorResponseSchema.parse(JSON.parse(body)).error.code;

async function createChild(token: string, nickname = 'Sky') {
  const response = await send({
    method: 'POST',
    url: '/api/v1/children',
    token,
    payload: { nickname, ageBand: '4-5' },
  });
  expect(response.statusCode).toBe(201);
  return childProfileResponseSchema.parse(response.json());
}

describe('child profiles', () => {
  it('requires a signed-in parent for every route', async () => {
    const id = '01930000-0000-7000-8000-000000000001';
    const requests = [
      send({ method: 'GET', url: '/api/v1/children' }),
      send({
        method: 'POST',
        url: '/api/v1/children',
        payload: { nickname: 'Sky', ageBand: '4-5' },
      }),
      send({ method: 'GET', url: `/api/v1/children/${id}` }),
      send({ method: 'PATCH', url: `/api/v1/children/${id}`, payload: { nickname: 'Rain' } }),
      send({ method: 'DELETE', url: `/api/v1/children/${id}` }),
    ];
    for (const response of await Promise.all(requests)) {
      expect(response.statusCode).toBe(401);
      expect(errorCode(response.body)).toBe('unauthenticated');
    }
  });

  it('creates, lists, reads, updates and deletes a profile', async () => {
    const token = await register('parent@example.test');
    const child = await createChild(token);
    expect(child).toMatchObject({ nickname: 'Sky', ageBand: '4-5', preferences: {} });

    const list = await send({ method: 'GET', url: '/api/v1/children', token });
    expect(list.json()).toEqual({ items: [child] });

    const updated = await send({
      method: 'PATCH',
      url: `/api/v1/children/${child.id}`,
      token,
      payload: { ageBand: '6-8', preferences: { reducedMotion: true } },
    });
    expect(updated.statusCode).toBe(200);
    expect(updated.json()).toMatchObject({
      nickname: 'Sky',
      ageBand: '6-8',
      preferences: { reducedMotion: true },
    });

    const deleted = await send({ method: 'DELETE', url: `/api/v1/children/${child.id}`, token });
    expect(deleted.statusCode).toBe(204);
    const after = await send({ method: 'GET', url: `/api/v1/children/${child.id}`, token });
    expect(after.statusCode).toBe(404);
  });

  it("treats another parent's profile as not found", async () => {
    const owner = await register('owner@example.test');
    const stranger = await register('stranger@example.test');
    const child = await createChild(owner);
    const url = `/api/v1/children/${child.id}`;

    const attempts = [
      await send({ method: 'GET', url, token: stranger }),
      await send({ method: 'PATCH', url, token: stranger, payload: { nickname: 'Taken' } }),
      await send({ method: 'DELETE', url, token: stranger }),
    ];
    for (const response of attempts) {
      expect(response.statusCode).toBe(404);
      expect(errorCode(response.body)).toBe('not_found');
    }
    const list = await send({ method: 'GET', url: '/api/v1/children', token: stranger });
    expect(list.json()).toEqual({ items: [] });

    const ownersView = await send({ method: 'GET', url, token: owner });
    expect(ownersView.json()).toMatchObject({ nickname: 'Sky' });
  });

  it.each([
    ['a birth date', { nickname: 'Sky', ageBand: '4-5', birthDate: '2020-01-01' }],
    ['a long nickname', { nickname: 'x'.repeat(31), ageBand: '4-5' }],
    ['an unknown age band', { nickname: 'Sky', ageBand: '12' }],
    ['unknown preferences', { nickname: 'Sky', ageBand: '4-5', preferences: { location: 'x' } }],
  ])('rejects a profile with %s without echoing the input', async (_label, payload) => {
    const token = await register('parent@example.test');
    const response = await send({ method: 'POST', url: '/api/v1/children', token, payload });
    expect(response.statusCode).toBe(400);
    expect(errorCode(response.body)).toBe('bad_request');
    expect(response.body).not.toContain('2020');
  });

  it('rejects a malformed profile id', async () => {
    const token = await register('parent@example.test');
    const response = await send({ method: 'GET', url: '/api/v1/children/not-a-uuid', token });
    expect(response.statusCode).toBe(400);
  });

  it(`allows at most ${String(MAX_CHILD_PROFILES)} profiles per parent`, async () => {
    const token = await register('parent@example.test');
    for (let index = 0; index < MAX_CHILD_PROFILES; index++) {
      await createChild(token, `Child ${String(index)}`);
    }
    const response = await send({
      method: 'POST',
      url: '/api/v1/children',
      token,
      payload: { nickname: 'One more', ageBand: '4-5' },
    });
    expect(response.statusCode).toBe(409);
    expect(errorCode(response.body)).toBe('limit_reached');
  });
});
