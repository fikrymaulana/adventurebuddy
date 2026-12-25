import { readPackDirectory } from '@adventure-buddy/content-provider';
import {
  adventureDetailSchema,
  guestViewSchema,
  apiErrorResponseSchema,
  sessionConflictResponseSchema,
  sessionViewSchema,
  type AdventureCommand,
  type SessionView,
} from '@adventure-buddy/contracts';
import { publishContentVersion } from '@adventure-buddy/database';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogueMetadata } from '../src/content/catalogue-metadata.ts';
import { useApi } from './integration.ts';
import { DEMO_CONTENT_ROOT } from './support.ts';

const { send, register, db, query } = useApi();

const errorCode = (body: string) => apiErrorResponseSchema.parse(JSON.parse(body)).error.code;

async function publishDemo() {
  const { pack, checksum } = await readPackDirectory(join(DEMO_CONTENT_ROOT, 'colour-hunt'));
  const { adventureId } = await publishContentVersion(db, {
    contentKey: pack.contentKey,
    version: pack.version,
    checksum,
    createdBy: 'test',
    catalogue: catalogueMetadata(pack),
  });
  return adventureId;
}

async function setUp(email = 'parent@example.test') {
  const adventureId = await publishDemo();
  const token = await register(email);
  const child = await send({
    method: 'POST',
    url: '/api/v1/children',
    token,
    payload: { nickname: 'Sky', ageBand: '4-5' },
  });
  const childProfileId = child.json<{ id: string }>().id;
  return { token, adventureId, childProfileId };
}

async function start(token: string, childProfileId: string, adventureId: string) {
  return send({
    method: 'POST',
    url: '/api/v1/adventure-sessions',
    token,
    payload: { childProfileId, adventureId },
  });
}

async function startView(token: string, childProfileId: string, adventureId: string) {
  const response = await start(token, childProfileId, adventureId);
  expect(response.statusCode).toBe(201);
  return sessionViewSchema.parse(response.json());
}

let keyCounter = 0;
const newKey = () => `test-key-${String(++keyCounter).padStart(12, '0')}`;

function command(
  token: string,
  view: SessionView,
  body: AdventureCommand & Record<string, unknown>,
  options: { key?: string; version?: number } = {},
) {
  return send({
    method: 'POST',
    url: `/api/v1/adventure-sessions/${view.session.id}/commands`,
    token,
    payload: {
      ...body,
      expectedSessionVersion: options.version ?? view.session.sessionVersion,
      idempotencyKey: options.key ?? newKey(),
    },
  });
}

/** Sends commands in order, each at the latest version, failing on any rejection. */
async function play(token: string, view: SessionView, ...commands: AdventureCommand[]) {
  let current = view;
  for (const next of commands) {
    const response = await command(token, current, next);
    expect(response.statusCode, response.body).toBe(200);
    current = sessionViewSchema.parse(response.json());
  }
  return current;
}

const toActivity: AdventureCommand[] = [
  { command: 'continue' },
  { command: 'choice_selected', choiceKey: 'red' },
];

async function eventCount(sessionId: string) {
  const [row] = await query<{ count: number }>(
    'SELECT count(*)::int AS count FROM adventure_events WHERE session_id = $1',
    [sessionId],
  );
  return row?.count;
}

describe('adventure catalogue', () => {
  it('lists published adventures with parent-facing metadata only', async () => {
    const { token, adventureId } = await setUp();
    const list = await send({ method: 'GET', url: '/api/v1/adventures', token });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toMatchObject({ items: [{ id: adventureId, title: 'Colour Hunt' }] });

    const detail = await send({ method: 'GET', url: `/api/v1/adventures/${adventureId}`, token });
    expect(adventureDetailSchema.parse(detail.json())).toMatchObject({
      supervisionLevel: 'adult_nearby',
      setting: 'indoor',
    });
    for (const secret of ['pick-colour', 'nodes', 'startNode', 'contentKey', 'checksum']) {
      expect(detail.body).not.toContain(secret);
    }
  });

  it('requires a signed-in parent', async () => {
    const response = await send({ method: 'GET', url: '/api/v1/adventures' });
    expect(response.statusCode).toBe(401);
  });
});

describe('adventure sessions', () => {
  it('requires a signed-in parent for every route', async () => {
    const id = '01930000-0000-7000-8000-000000000001';
    const base = `/api/v1/adventure-sessions/${id}`;
    const responses = await Promise.all([
      send({
        method: 'POST',
        url: '/api/v1/adventure-sessions',
        payload: { childProfileId: id, adventureId: id },
      }),
      send({ method: 'GET', url: base }),
      send({
        method: 'POST',
        url: `${base}/commands`,
        payload: { command: 'continue', expectedSessionVersion: 1, idempotencyKey: newKey() },
      }),
      send({ method: 'POST', url: `${base}/pause` }),
      send({ method: 'POST', url: `${base}/abandon` }),
    ]);
    for (const response of responses) expect(response.statusCode).toBe(401);
  });

  it('plays the demo adventure to completion and records it once', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const started = await startView(token, childProfileId, adventureId);
    expect(started.step?.interaction.type).toBe('dialogue');

    const done = await play(
      token,
      started,
      ...toActivity,
      { command: 'activity_completed', activityKey: 'find-red' },
      { command: 'observation_done' },
      { command: 'answer_selected', answerKey: 'green' },
      { command: 'continue' },
    );
    expect(done.session).toMatchObject({ status: 'completed', sessionVersion: 7 });
    expect(done.step?.interaction.type).toBe('completion');
    expect(done.session.completedAt).not.toBeNull();

    const completions = await query(
      'SELECT session_id AS "sessionId", reward_key AS "rewardKey" FROM adventure_completions',
    );
    expect(completions).toEqual([{ sessionId: done.session.id, rewardKey: 'colour-explorer' }]);

    const url = '/api/v1/children/' + childProfileId + '/history';
    const history = await send({ method: 'GET', url, token });
    expect(history.json()).toMatchObject({
      items: [{ title: 'Colour Hunt', completedAt: done.session.completedAt }],
    });
    expect((await send({ method: 'GET', url })).statusCode).toBe(401);
    const other = await register('other-history@example.test');
    expect((await send({ method: 'GET', url, token: other })).statusCode).toBe(404);

    const after = await command(token, done, { command: 'continue' });
    expect(after.statusCode).toBe(409);
    expect(errorCode(after.body)).toBe('session_ended');
  });

  it('never sends node keys, engine state or correct answers to the browser', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const started = await startView(token, childProfileId, adventureId);
    const question = await play(
      token,
      started,
      ...toActivity,
      {
        command: 'activity_skipped',
        activityKey: 'find-red',
      },
      { command: 'observation_done' },
    );
    expect(question.step?.interaction.type).toBe('question');

    const body = JSON.stringify(question);
    for (const secret of [
      'currentNodeKey',
      'state',
      'colour-mix',
      'star-explorer',
      'correct',
      'contentVersion',
    ]) {
      expect(body).not.toContain(`"${secret}"`);
    }
    expect(body).not.toContain('Here is your');
  });

  it('resumes the open session instead of starting another one', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const first = await startView(token, childProfileId, adventureId);
    const moved = await play(token, first, { command: 'continue' });

    const again = await start(token, childProfileId, adventureId);
    expect(again.statusCode).toBe(200);
    expect(sessionViewSchema.parse(again.json())).toEqual(moved);

    const fetched = await send({
      method: 'GET',
      url: `/api/v1/adventure-sessions/${first.session.id}`,
      token,
    });
    expect(fetched.json()).toEqual(moved);
  });

  it('rejects commands that do not fit the current step without changing it', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const atChoice = await play(token, view, { command: 'continue' });

    for (const bad of [
      { command: 'choice_selected', choiceKey: 'green' },
      { command: 'activity_completed', activityKey: 'find-red' },
      { command: 'continue' },
    ] as const) {
      const response = await command(token, atChoice, bad);
      expect(response.statusCode).toBe(422);
      expect(errorCode(response.body)).toBe('invalid_command');
    }
    const current = await send({
      method: 'GET',
      url: `/api/v1/adventure-sessions/${view.session.id}`,
      token,
    });
    expect(current.json()).toEqual(atChoice);
    expect(await eventCount(view.session.id)).toBe(2);
  });

  it.each([
    ['a next node', { command: 'continue', nextNodeKey: 'finish' }],
    ['a reward', { command: 'continue', rewardKey: 'colour-explorer' }],
    ['a score', { command: 'continue', score: 100 }],
    ['an unknown command', { command: 'skip_to_end' }],
  ])('refuses a client-chosen %s', async (_label, body) => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const response = await command(token, view, body as AdventureCommand);
    expect(response.statusCode).toBe(400);
    expect(await eventCount(view.session.id)).toBe(1);
  });

  it('applies a retried command once and returns the same result', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const key = newKey();
    const first = await command(token, view, { command: 'continue' }, { key });
    const retry = await command(token, view, { command: 'continue' }, { key });
    expect(first.statusCode).toBe(200);
    expect(retry.statusCode).toBe(200);
    expect(retry.json()).toEqual(first.json());
    expect(sessionViewSchema.parse(retry.json()).session.sessionVersion).toBe(2);
    expect(await eventCount(view.session.id)).toBe(2);
  });

  it('applies concurrent duplicates once', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const key = newKey();
    const responses = await Promise.all(
      [1, 2, 3].map(() => command(token, view, { command: 'continue' }, { key })),
    );
    for (const response of responses) expect(response.statusCode, response.body).toBe(200);
    expect(await eventCount(view.session.id)).toBe(2);
  });

  it('refuses a retry key reused for a different command', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const key = newKey();
    const moved = await command(token, view, { command: 'continue' }, { key });
    const reused = await command(
      token,
      sessionViewSchema.parse(moved.json()),
      { command: 'choice_selected', choiceKey: 'red' },
      { key },
    );
    expect(reused.statusCode).toBe(422);
    expect(errorCode(reused.body)).toBe('idempotency_key_reused');
  });

  it('answers a stale version with a conflict carrying the current step', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const moved = await play(token, view, { command: 'continue' });

    const stale = await command(token, view, { command: 'continue' });
    expect(stale.statusCode).toBe(409);
    const body = sessionConflictResponseSchema.parse(stale.json());
    expect(body.error.code).toBe('session_conflict');
    expect(body.current).toEqual(moved);
  });

  it('pauses, refuses progress while paused, and resumes', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const url = `/api/v1/adventure-sessions/${view.session.id}/pause`;
    const paused = await send({ method: 'POST', url, token });
    expect(paused.statusCode).toBe(200);
    const pausedView = sessionViewSchema.parse(paused.json());
    expect(pausedView.session.status).toBe('paused');
    expect(pausedView.step?.status).toBe('paused');

    // Pausing again changes nothing.
    const again = await send({ method: 'POST', url, token });
    expect(again.json()).toEqual(pausedView);

    const blocked = await command(token, pausedView, { command: 'continue' });
    expect(blocked.statusCode).toBe(409);
    expect(errorCode(blocked.body)).toBe('session_paused');

    const resumed = await play(token, pausedView, { command: 'resume' });
    expect(resumed.session.status).toBe('active');
    expect(resumed.step?.interaction.type).toBe('dialogue');
  });

  it('abandons a session, after which a new one can start', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const abandoned = await send({
      method: 'POST',
      url: `/api/v1/adventure-sessions/${view.session.id}/abandon`,
      token,
    });
    expect(abandoned.statusCode).toBe(200);
    expect(abandoned.json()).toMatchObject({ session: { status: 'abandoned' }, step: null });

    const blocked = await command(token, view, { command: 'continue' }, { version: 2 });
    expect(blocked.statusCode).toBe(409);
    expect(errorCode(blocked.body)).toBe('session_ended');

    const next = await startView(token, childProfileId, adventureId);
    expect(next.session.id).not.toBe(view.session.id);
  });

  it('expires a session left for too long', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    await query(
      "UPDATE adventure_sessions SET expires_at = started_at + interval '1 millisecond' WHERE id = $1",
      [view.session.id],
    );

    const fetched = await send({
      method: 'GET',
      url: `/api/v1/adventure-sessions/${view.session.id}`,
      token,
    });
    expect(fetched.json()).toMatchObject({ session: { status: 'expired' }, step: null });
    const blocked = await command(token, view, { command: 'continue' }, { version: 2 });
    expect(errorCode(blocked.body)).toBe('session_ended');
  });

  it('extends the expiry by 24 hours with each step', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const moved = await play(token, view, { command: 'continue' });
    const hours = (Date.parse(moved.session.expiresAt) - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(23.9);
    expect(hours).toBeLessThanOrEqual(24);
  });

  it('hides sessions and children from other parents', async () => {
    const { token, adventureId, childProfileId } = await setUp();
    const view = await startView(token, childProfileId, adventureId);
    const stranger = await register('stranger@example.test');
    const base = `/api/v1/adventure-sessions/${view.session.id}`;

    const responses = [
      await send({ method: 'GET', url: base, token: stranger }),
      await command(stranger, view, { command: 'continue' }),
      await send({ method: 'POST', url: `${base}/pause`, token: stranger }),
      await send({ method: 'POST', url: `${base}/abandon`, token: stranger }),
      await start(stranger, childProfileId, adventureId),
    ];
    for (const response of responses) {
      expect(response.statusCode).toBe(404);
      expect(errorCode(response.body)).toBe('not_found');
    }
    expect(await eventCount(view.session.id)).toBe(1);
  });

  it('refuses an adventure that is not published', async () => {
    const { token, childProfileId } = await setUp();
    const response = await start(token, childProfileId, '01930000-0000-7000-8000-000000000009');
    expect(response.statusCode).toBe(404);
    expect(errorCode(response.body)).toBe('adventure_unavailable');
  });
});

describe('guest demo', () => {
  it('scopes a temporary session to the cookie and counts each completion only once', async () => {
    await publishDemo();
    const url = '/api/v1/guest';
    const start = await send({ method: 'POST', url, payload: {} });
    expect(start.statusCode).toBe(200);
    const cookie = start.cookies.find((item) => item.name === 'ab_guest');
    expect(cookie?.httpOnly).toBe(true);
    const headers = { cookie: 'ab_guest=' + String(cookie?.value) };
    expect((await send({ method: 'GET', url })).json()).toBeNull();
    expect(start.body).not.toContain('currentNodeKey');
    let current = guestViewSchema.parse(start.json());
    for (let round = 1; round <= 3; round++) {
      if (round > 1)
        current = guestViewSchema.parse(
          (await send({ method: 'POST', url, payload: {}, headers })).json(),
        );
      const commandUrl = url + '/' + current.session.id + '/commands';
      for (const action of [
        ...toActivity,
        { command: 'activity_completed', activityKey: 'find-red' },
        { command: 'observation_done' },
        { command: 'answer_selected', answerKey: 'green' },
        { command: 'continue' },
      ]) {
        const payload = {
          ...action,
          expectedSessionVersion: current.session.sessionVersion,
          idempotencyKey: newKey(),
        };
        const response = await send({ method: 'POST', url: commandUrl, payload, headers });
        expect(response.statusCode).toBe(200);
        current = guestViewSchema.parse(response.json());
        expect((await send({ method: 'POST', url: commandUrl, payload, headers })).json()).toEqual(
          current,
        );
      }
      expect(current.session.status).toBe('completed');
      expect(current.remindParent).toBe(round === 2);
    }
    expect(await query('SELECT id FROM users')).toHaveLength(0);
    expect(await query('SELECT id FROM adventure_completions')).toHaveLength(0);
  });
});
