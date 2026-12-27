import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeEngine } from '../fake-engine.ts';
import { parseLock, type NarrationLock } from '../lock.ts';
import type { ReviewLine } from '../review.ts';
import { demoPackDirectory } from '../test-helpers.ts';
import { parseTrust } from '../trust.ts';
import { runGenerate } from './generate-command.ts';
import { startReviewServer, type ReviewServer, type ReviewServerOptions } from './review-server.ts';

const token = 'test-token-0123456789abcdef';
let root: string;
let packDirectory: string;
let lockPath: string;
let server: ReviewServer | undefined;
let port: number;

const generate = () =>
  runGenerate({
    packDirectory,
    lockPath,
    locale: 'en',
    postProcess: 'passthrough',
    engines: { fake: createFakeEngine() },
    log: () => undefined,
  });

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'narration-review-'));
  packDirectory = join(root, 'colour-hunt');
  lockPath = join(root, 'colour-hunt.narration.lock.json');
  await cp(fileURLToPath(demoPackDirectory), packDirectory, { recursive: true });
  await writeFile(
    join(root, 'narration.config.json'),
    JSON.stringify({
      schemaVersion: 1,
      defaultProfile: 'narrator',
      profiles: { narrator: { en: { engine: 'fake', settings: { format: 'mp3' } } } },
    }),
  );
  await generate();
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  await rm(root, { recursive: true, force: true });
});

async function start(overrides: Partial<ReviewServerOptions> = {}) {
  server = await startReviewServer({
    packDirectory,
    lockPath,
    trustPath: join(root, 'narration.trust.json'),
    locale: 'en',
    token,
    ...overrides,
  });
  port = Number(new URL(server.url).port);
  return server;
}

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

/** A raw request, so tests can send any Host and Origin header. */
function send(
  path: string,
  options: { method?: string; headers?: Record<string, string>; body?: unknown } = {},
): Promise<Reply> {
  return new Promise((resolve, reject) => {
    const body = options.body === undefined ? undefined : JSON.stringify(options.body);
    const request = httpRequest(
      {
        host: '127.0.0.1',
        port,
        path,
        method: options.method ?? 'GET',
        headers: {
          host: `127.0.0.1:${String(port)}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...options.headers,
        },
      },
      (response) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          resolve({
            status: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks),
          });
        });
      },
    );
    request.on('error', reject);
    request.end(body);
  });
}

const api = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  send(path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'x-review-token': token, ...headers },
    body,
  });

const json = (reply: Reply) => JSON.parse(reply.body.toString('utf8')) as Record<string, unknown>;
const readLock = async (): Promise<NarrationLock> =>
  parseLock(JSON.parse(await readFile(lockPath, 'utf8')));
const lines = (reply: Reply) => json(reply).lines as ReviewLine[];

describe('narration:review server', () => {
  it('listens on 127.0.0.1 with a token in its address', async () => {
    const { url } = await start();
    expect(url).toMatch(new RegExp(`^http://127\\.0\\.0\\.1:\\d+/\\?token=${token}$`));
  });

  it('serves the page only with the token, with a strict content security policy', async () => {
    await start();
    expect((await send('/')).status).toBe(403);
    expect((await send('/?token=wrong')).status).toBe(403);
    const page = await send(`/?token=${token}`);
    expect(page.status).toBe(200);
    expect(page.headers['content-security-policy']).toContain("default-src 'none'");
    expect(page.headers['content-security-policy']).toContain("script-src 'self'");
    expect(page.body.toString()).toContain('<script src="/review.js" defer></script>');
  });

  it('refuses other Host headers, so DNS rebinding cannot reach it', async () => {
    await start();
    const reply = await send(`/?token=${token}`, {
      headers: { host: `evil.example:${String(port)}` },
    });
    expect(reply.status).toBe(421);
  });

  it('needs the token header and a same-origin request for the API', async () => {
    await start();
    expect((await send('/api/lines')).status).toBe(403);
    expect((await api('/api/lines', undefined, { origin: 'http://evil.example' })).status).toBe(
      403,
    );
    const reply = await api('/api/lines', undefined, {
      origin: `http://127.0.0.1:${String(port)}`,
    });
    expect(reply.status).toBe(200);
    expect(json(reply)).toMatchObject({ contentKey: 'colour-hunt', canRegenerate: false });
    expect(lines(reply)).toHaveLength(9);
  });

  it('records an approval in the lock file', async () => {
    await start();
    const before = await readLock();
    const entry = before.entries.welcome;
    if (!entry) throw new Error('no welcome entry');
    const reply = await api('/api/review', {
      nodeKey: 'welcome',
      sha256: entry.output.sha256,
      decision: 'approved',
    });
    expect(reply.status).toBe(200);
    expect(lines(reply).find((line) => line.nodeKey === 'welcome')?.status).toBe('approved');
    expect((await readLock()).entries.welcome?.review.state).toBe('approved');
  });

  it("adds the decision to its voice track's record", async () => {
    await start();
    const entry = (await readLock()).entries.welcome;
    if (!entry?.track) throw new Error('no welcome entry with a track');
    await api('/api/review', {
      nodeKey: 'welcome',
      sha256: entry.output.sha256,
      decision: 'approved',
    });
    const trust = parseTrust(
      JSON.parse(await readFile(join(root, 'narration.trust.json'), 'utf8')),
    );
    expect(trust.tracks[entry.track]?.events).toEqual([
      {
        at: expect.any(String) as string,
        contentKey: 'colour-hunt',
        nodeKey: 'welcome',
        sha256: entry.output.sha256,
        decision: 'approved',
        spotCheck: false,
      },
    ]);
  });

  it('refuses a decision on a recording the page did not play', async () => {
    await start();
    const reply = await api('/api/review', {
      nodeKey: 'welcome',
      sha256: '0'.repeat(64),
      decision: 'approved',
    });
    expect(reply.status).toBe(409);
    expect((await readLock()).entries.welcome?.review.state).toBe('generated');
  });

  it('rejects malformed and oversized requests', async () => {
    await start();
    expect((await api('/api/review', { nodeKey: 'welcome' })).status).toBe(400);
    expect((await api('/api/review', { padding: 'x'.repeat(5000) })).status).toBe(413);
    const plain = await send('/api/review', {
      method: 'POST',
      headers: { 'x-review-token': token, 'content-type': 'text/plain' },
      body: {},
    });
    expect(plain.status).toBe(415);
  });

  it('applies concurrent decisions one after another, losing none', async () => {
    await start();
    const lock = await readLock();
    await Promise.all(
      Object.entries(lock.entries).map(([nodeKey, entry]) =>
        api('/api/review', { nodeKey, sha256: entry.output.sha256, decision: 'approved' }),
      ),
    );
    const after = await readLock();
    expect(Object.values(after.entries).every((entry) => entry.review.state === 'approved')).toBe(
      true,
    );
  });

  it('serves recordings the lock file knows, with byte ranges', async () => {
    await start();
    const sha256 = (await readLock()).entries.welcome?.output.sha256 ?? '';
    expect((await send(`/media/${sha256}.mp3`)).status).toBe(403);
    const full = await send(`/media/${sha256}.mp3?token=${token}`);
    expect(full.status).toBe(200);
    expect(full.headers['content-type']).toBe('audio/mpeg');
    const part = await send(`/media/${sha256}.mp3?token=${token}`, {
      headers: { range: 'bytes=0-9' },
    });
    expect(part.status).toBe(206);
    expect(part.body).toEqual(full.body.subarray(0, 10));
    expect((await send(`/media/${'a'.repeat(64)}.mp3?token=${token}`)).status).toBe(404);
    const traversal = await send(`/media/..%2Fpack.json?token=${token}`);
    expect(traversal.status).toBe(403);
    expect(traversal.body.toString()).not.toContain('contentKey');
  });

  it('makes a new take: the line is rejected, generated again and back in the queue', async () => {
    await start({
      regenerate: async () => {
        await generate();
      },
    });
    const before = (await readLock()).entries.welcome;
    if (!before) throw new Error('no welcome entry');
    const reply = await api('/api/regenerate', {
      nodeKey: 'welcome',
      sha256: before.output.sha256,
    });
    expect(reply.status).toBe(200);
    const after = (await readLock()).entries.welcome;
    expect(after?.seed).toBe(before.seed + 1);
    expect(after?.output.sha256).not.toBe(before.output.sha256);
    expect(after?.review.state).toBe('generated');
    expect(lines(reply).find((line) => line.nodeKey === 'welcome')?.sha256).toBe(
      after?.output.sha256,
    );
  });

  it('offers no new take without a narration config', async () => {
    await start();
    const sha256 = (await readLock()).entries.welcome?.output.sha256 ?? '';
    expect((await api('/api/regenerate', { nodeKey: 'welcome', sha256 })).status).toBe(404);
  });
});
