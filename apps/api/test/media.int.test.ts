import { createDirectoryContentProvider } from '@adventure-buddy/content-provider';
import { writeMediaPack } from '@adventure-buddy/content-provider/testing';
import {
  apiErrorResponseSchema,
  guestViewSchema,
  sessionViewSchema,
  type AdventureCommand,
  type SessionView,
} from '@adventure-buddy/contracts';
import { publishContentVersion, withdrawContentVersion } from '@adventure-buddy/database';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { catalogueMetadata } from '../src/content/catalogue-metadata.ts';
import { useApi } from './integration.ts';

const root = mkdtempSync(join(tmpdir(), 'ab-media-'));
const fixture = writeMediaPack(root);
const content = createDirectoryContentProvider({ root });
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const { send, register, db } = useApi({ content, guestChecksums: [fixture.checksum] });

const fileName = (path: string) => path.replace(/^media\//, '');
const errorCode = (body: string) => apiErrorResponseSchema.parse(JSON.parse(body)).error.code;

async function setUp(email = 'parent@example.test') {
  const pack = await content.loadPack('colour-hunt', '1.0.0');
  if (!pack) throw new Error('fixture missing');
  const { adventureId } = await publishContentVersion(db, {
    contentKey: 'colour-hunt',
    version: '1.0.0',
    checksum: fixture.checksum,
    createdBy: 'test',
    catalogue: catalogueMetadata(pack),
  });
  const token = await register(email);
  const child = await send({
    method: 'POST',
    url: '/api/v1/children',
    token,
    payload: { nickname: 'Sky', ageBand: '4-5' },
  });
  const started = await send({
    method: 'POST',
    url: '/api/v1/adventure-sessions',
    token,
    payload: { childProfileId: child.json<{ id: string }>().id, adventureId },
  });
  return { token, view: sessionViewSchema.parse(started.json()) };
}

const mediaPath = (view: SessionView, path: string) =>
  `/api/v1/adventure-sessions/${view.session.id}/media/${fileName(path)}`;

let keyCounter = 0;
async function play(token: string, view: SessionView, ...commands: AdventureCommand[]) {
  let current = view;
  for (const command of commands) {
    const response = await send({
      method: 'POST',
      url: `/api/v1/adventure-sessions/${current.session.id}/commands`,
      token,
      payload: {
        ...command,
        expectedSessionVersion: current.session.sessionVersion,
        idempotencyKey: `media-key-${String(++keyCounter).padStart(10, '0')}`,
      },
    });
    expect(response.statusCode, response.body).toBe(200);
    current = sessionViewSchema.parse(response.json());
  }
  return current;
}

describe('step media', () => {
  it('gives each step session-scoped media URLs, never storage paths or asset keys', async () => {
    const { view } = await setUp();
    const interaction = view.step?.interaction;
    expect(interaction).toMatchObject({
      image: {
        url: mediaPath(view, fixture.media.welcomeImage),
        alt: 'A friendly guide waving hello.',
      },
      audio: { url: mediaPath(view, fixture.media.welcomeAudio) },
    });
    const body = JSON.stringify(view);
    for (const secret of ['guide-wave', 'welcome-chime', 'finish-star', 'colour-hunt/1.0.0']) {
      expect(body).not.toContain(secret);
    }
    expect(body).not.toContain(fileName(fixture.media.finishImage));
  });

  it('streams the current step’s files with strict headers', async () => {
    const { token, view } = await setUp();
    const image = await send({
      method: 'GET',
      url: mediaPath(view, fixture.media.welcomeImage),
      token,
    });
    expect(image.statusCode).toBe(200);
    expect(image.rawPayload).toEqual(fixture.bytes[fixture.media.welcomeImage]);
    expect(image.headers).toMatchObject({
      'content-type': 'image/png',
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'accept-ranges': 'bytes',
      'content-disposition': 'inline',
    });
    expect(image.headers['content-security-policy']).toContain("default-src 'none'");
  });

  it('serves byte ranges, as Safari needs for audio', async () => {
    const { token, view } = await setUp();
    const url = mediaPath(view, fixture.media.welcomeAudio);
    const audio = fixture.bytes[fixture.media.welcomeAudio];
    if (!audio) throw new Error('fixture missing');
    const size = audio.length;

    const first = await send({ method: 'GET', url, token, headers: { range: 'bytes=0-9' } });
    expect(first.statusCode).toBe(206);
    expect(first.headers['content-range']).toBe(`bytes 0-9/${String(size)}`);
    expect(first.headers['content-type']).toBe('audio/mpeg');
    expect(first.rawPayload).toEqual(audio.subarray(0, 10));

    const tail = await send({ method: 'GET', url, token, headers: { range: 'bytes=-5' } });
    expect(tail.rawPayload).toEqual(audio.subarray(size - 5));
    const rest = await send({ method: 'GET', url, token, headers: { range: 'bytes=100-' } });
    expect(rest.headers['content-range']).toBe(`bytes 100-${String(size - 1)}/${String(size)}`);

    const outside = await send({
      method: 'GET',
      url,
      token,
      headers: { range: `bytes=${String(size)}-` },
    });
    expect(outside.statusCode).toBe(416);
    expect(outside.headers['content-range']).toBe(`bytes */${String(size)}`);
  });

  it('refuses files from other steps, including ones already passed', async () => {
    const { token, view } = await setUp();
    const later = await send({
      method: 'GET',
      url: mediaPath(view, fixture.media.finishImage),
      token,
    });
    expect(later.statusCode).toBe(404);

    const moved = await play(token, view, { command: 'continue' });
    const earlier = await send({
      method: 'GET',
      url: mediaPath(moved, fixture.media.welcomeImage),
      token,
    });
    expect(earlier.statusCode).toBe(404);
  });

  it('serves the final step’s media once the adventure is complete', async () => {
    const { token, view } = await setUp();
    const done = await play(
      token,
      view,
      { command: 'continue' },
      { command: 'choice_selected', choiceKey: 'red' },
      { command: 'activity_skipped', activityKey: 'find-red' },
      { command: 'activity_skipped', activityKey: 'look-soft' },
      { command: 'answer_selected', answerKey: 'green' },
      { command: 'continue' },
    );
    expect(done.session.status).toBe('completed');
    const star = await send({
      method: 'GET',
      url: mediaPath(done, fixture.media.finishImage),
      token,
    });
    expect(star.statusCode).toBe(200);
  });

  it('hides media from other parents and from signed-out requests', async () => {
    const { view } = await setUp();
    const url = mediaPath(view, fixture.media.welcomeImage);
    const stranger = await register('stranger@example.test');
    const other = await send({ method: 'GET', url, token: stranger });
    expect(other.statusCode).toBe(404);
    expect(errorCode(other.body)).toBe('not_found');
    expect((await send({ method: 'GET', url })).statusCode).toBe(401);
  });

  it('stops serving media once a session is abandoned or its content withdrawn', async () => {
    const first = await setUp();
    const url = mediaPath(first.view, fixture.media.welcomeImage);
    await send({
      method: 'POST',
      url: `/api/v1/adventure-sessions/${first.view.session.id}/abandon`,
      token: first.token,
    });
    expect((await send({ method: 'GET', url, token: first.token })).statusCode).toBe(404);

    const second = await setUp('second@example.test');
    await withdrawContentVersion(db, { contentKey: 'colour-hunt', version: '1.0.0' });
    const withdrawn = await send({
      method: 'GET',
      url: mediaPath(second.view, fixture.media.welcomeImage),
      token: second.token,
    });
    expect(withdrawn.statusCode).toBe(404);
  });

  it.each(['pack.json', '..%2Fpack.json', `${'A'.repeat(32)}.png`, `${'a'.repeat(32)}.svg`])(
    'rejects the file name %j before any lookup',
    async (file) => {
      const { token, view } = await setUp();
      const response = await send({
        method: 'GET',
        url: `/api/v1/adventure-sessions/${view.session.id}/media/${file}`,
        token,
      });
      expect([400, 404]).toContain(response.statusCode);
      expect(response.body).not.toContain('{"schemaVersion"');
    },
  );
});

it('streams only current guest media and keeps replacement sessions separate', async () => {
  await setUp();
  const url = '/api/v1/guest';
  const started = await send({ method: 'POST', url, payload: {} });
  const first = guestViewSchema.parse(started.json());
  const headers = {
    cookie: 'ab_guest=' + String(started.cookies.find((c) => c.name === 'ab_guest')?.value),
  };
  const audio = first.step?.interaction.audio?.url;
  if (!audio) throw new Error('Missing guest audio');
  const response = await send({
    method: 'GET',
    url: audio,
    headers: { ...headers, range: 'bytes=0-2' },
  });
  expect(response.statusCode).toBe(206);
  expect(response.headers['cache-control']).toBe('private, no-store');
  expect(response.rawPayload.toString()).toBe('ID3');
  const advance = await send({
    method: 'POST',
    url: url + '/' + first.session.id + '/commands',
    headers,
    payload: {
      command: 'continue',
      expectedSessionVersion: 1,
      idempotencyKey: 'guest-test-command-001',
    },
  });
  expect(advance.statusCode).toBe(200);
  expect((await send({ method: 'GET', url: audio, headers })).statusCode).toBe(404);
  const second = await send({
    method: 'POST',
    url,
    payload: { replace: first.session.id },
    headers,
  });
  expect(second.statusCode).toBe(200);
  expect((await send({ method: 'GET', url: audio, headers })).statusCode).toBe(404);
});
