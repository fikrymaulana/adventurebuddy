import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createS3ContentProvider } from './directory-provider.ts';
import { writeMediaPack, type MediaPackFixture } from './testing.ts';

/**
 * A minimal S3 stand-in: path-style GetObject and HeadObject (with Range) served from a
 * directory. Records every request so tests can check what was asked for.
 */
function stubS3(root: string, bucket: string, prefix: string) {
  const requests: { method: string; key: string; range?: string }[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://stub');
    const [, requestBucket, ...rest] = decodeURIComponent(url.pathname).split('/');
    const key = rest.join('/');
    const range = request.headers.range;
    requests.push({ method: request.method ?? '', key, ...(range ? { range } : {}) });

    let bytes: Buffer | undefined;
    if (requestBucket === bucket && key.startsWith(prefix) && !key.includes('..')) {
      try {
        bytes = readFileSync(join(root, key.slice(prefix.length)));
      } catch {
        bytes = undefined;
      }
    }
    if (!bytes) {
      response.writeHead(404, { 'content-type': 'application/xml' });
      response.end(
        request.method === 'HEAD'
          ? undefined
          : '<?xml version="1.0"?><Error><Code>NoSuchKey</Code><Message>none</Message></Error>',
      );
      return;
    }
    const match = /^bytes=(\d+)-(\d+)$/.exec(range ?? '');
    if (match) {
      const start = Number(match[1]);
      const end = Number(match[2]);
      response.writeHead(206, {
        'content-length': String(end - start + 1),
        'content-range': `bytes ${String(start)}-${String(end)}/${String(bytes.length)}`,
      });
      response.end(request.method === 'HEAD' ? undefined : bytes.subarray(start, end + 1));
      return;
    }
    response.writeHead(200, { 'content-length': String(bytes.length) });
    response.end(request.method === 'HEAD' ? undefined : bytes);
  });
  return { server, requests };
}

async function drain(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

let root: string;
let fixture: MediaPackFixture;
let stub: ReturnType<typeof stubS3>;
let endpoint: string;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'ab-s3-'));
  fixture = writeMediaPack(root);
  stub = stubS3(root, 'content', 'packs/');
  await new Promise<void>((resolve) => {
    stub.server.listen(0, '127.0.0.1', resolve);
  });
  endpoint = `http://127.0.0.1:${String((stub.server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  await new Promise((resolve) => stub.server.close(resolve));
  rmSync(root, { recursive: true, force: true });
});

const provider = () =>
  createS3ContentProvider({
    bucket: 'content',
    prefix: 'packs/',
    region: 'us-east-1',
    endpoint,
    credentials: { accessKeyId: 'test', secretAccessKey: 'test' },
  });

describe('S3 content provider', () => {
  it('loads a version and checks media sizes without downloading them', async () => {
    stub.requests.length = 0;
    const pack = await provider().loadPack('colour-hunt', '1.0.0', fixture.checksum);
    expect(pack?.startNode).toBe('welcome');
    expect(stub.requests.filter(({ method }) => method === 'GET').map(({ key }) => key)).toEqual([
      'packs/colour-hunt/1.0.0/pack.json',
    ]);
    expect(stub.requests.filter(({ method }) => method === 'HEAD')).toHaveLength(3);
  });

  it('returns nothing for a version that is not in storage', async () => {
    await expect(provider().loadPack('colour-hunt', '4.0.0')).resolves.toBeUndefined();
  });

  it('streams a media range', async () => {
    const media = await provider().openMedia('colour-hunt', '1.0.0', fixture.media.welcomeAudio, {
      start: 0,
      end: 9,
    });
    if (!media) throw new Error('missing');
    expect(media.contentType).toBe('audio/mpeg');
    expect(await drain(media.body)).toEqual(
      fixture.bytes[fixture.media.welcomeAudio]?.subarray(0, 10),
    );
    expect(stub.requests.at(-1)).toMatchObject({ method: 'GET', range: 'bytes=0-9' });
  });

  it('verifies every media hash when inspecting for publication', async () => {
    await expect(provider().inspectPack('colour-hunt', '1.0.0')).resolves.toMatchObject({
      checksum: fixture.checksum,
    });
  });
});
