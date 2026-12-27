import { readPackDirectory } from '@adventure-buddy/content-provider';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { z } from 'zod';
import type { NarrationLocale } from '../extract.ts';
import { serialiseLock } from '../lock.ts';
import { narrationMediaPath, writeFileAtomic } from '../pack-writer.ts';
import { recordReviewAndTrust, reviewLines } from '../review.ts';
import { serialiseTrust } from '../trust.ts';
import { readLockFile, readTrustFile } from './files.ts';
import { reviewPage, reviewScript, reviewStyles } from './review-page.ts';

export interface ReviewServerOptions {
  packDirectory: string;
  lockPath: string;
  /** The trust registry that records every decision for its voice track (ADR 0010 §4). */
  trustPath: string;
  locale: NarrationLocale;
  /** Makes new takes for rejected lines. Without it the page offers approve and reject only. */
  regenerate?: (signal: AbortSignal) => Promise<void>;
  /** Default 0: any free port. The server only ever listens on 127.0.0.1. */
  port?: number;
  /** Default: random. Every request other than the page's static files must carry it. */
  token?: string;
  now?: () => Date;
}

export interface ReviewServer {
  /** The page's address, including its token. */
  url: string;
  close: () => Promise<void>;
}

const MAX_BODY_BYTES = 4096;
const SHA256 = /^[0-9a-f]{64}$/;

const reviewBody = z
  .object({
    nodeKey: z.string().min(1).max(200),
    sha256: z.string().regex(SHA256),
    decision: z.enum(['approved', 'rejected']),
  })
  .strict();
const regenerateBody = z
  .object({ nodeKey: z.string().min(1).max(200), sha256: z.string().regex(SHA256) })
  .strict();

class HttpError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const securityHeaders = {
  'cache-control': 'no-store',
  'content-security-policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; media-src 'self'; " +
    "connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'cross-origin-resource-policy': 'same-origin',
};

function send(response: ServerResponse, status: number, type: string, body: string | Uint8Array) {
  response.writeHead(status, { ...securityHeaders, 'content-type': type });
  response.end(body);
}

const sendJson = (response: ServerResponse, status: number, value: unknown) => {
  send(response, status, 'application/json; charset=utf-8', JSON.stringify(value));
};

async function readBody(request: IncomingMessage): Promise<unknown> {
  if (!request.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'expected application/json');
  }
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'request too large');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'invalid JSON');
  }
}

/** Serves `bytes`, answering a single `Range` request as Safari needs for audio. */
function sendAudio(request: IncomingMessage, response: ServerResponse, bytes: Uint8Array) {
  const headers = { ...securityHeaders, 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? '');
  if (!range) {
    response.writeHead(200, { ...headers, 'content-length': String(bytes.length) });
    response.end(bytes);
    return;
  }
  const [, from = '', to = ''] = range;
  let start = from === '' ? bytes.length - Number(to) : Number(from);
  let end = from === '' || to === '' ? bytes.length - 1 : Number(to);
  start = Math.max(0, start);
  end = Math.min(end, bytes.length - 1);
  if (start > end) {
    response.writeHead(416, { ...headers, 'content-range': `bytes */${String(bytes.length)}` });
    response.end();
    return;
  }
  response.writeHead(206, {
    ...headers,
    'content-length': String(end - start + 1),
    'content-range': `bytes ${String(start)}-${String(end)}/${String(bytes.length)}`,
  });
  response.end(bytes.subarray(start, end + 1));
}

/**
 * `narration:review`'s local page (ADR 0010 §4). Listens on 127.0.0.1 only. A random token in
 * the page address guards every request, the Host header is checked against DNS rebinding, and
 * changes need a custom header that other sites cannot send. Pack and lock file are read again
 * on every request, so the page always shows what is on disk.
 */
export async function startReviewServer(options: ReviewServerOptions): Promise<ReviewServer> {
  const { packDirectory, lockPath, locale } = options;
  const token = options.token ?? randomBytes(24).toString('base64url');
  const now = options.now ?? (() => new Date());
  const controller = new AbortController();
  let port = 0;
  // Changes run one at a time, so two clicks never write the lock file from the same old copy.
  let queue: Promise<unknown> = Promise.resolve();
  const serialise = <T>(task: () => Promise<T>): Promise<T> => {
    const next = queue.then(task, task);
    queue = next.catch(() => undefined);
    return next;
  };

  const tokenMatches = (value: string | null | undefined) => {
    if (typeof value !== 'string') return false;
    const given = Buffer.from(value);
    const expected = Buffer.from(token);
    return given.length === expected.length && timingSafeEqual(given, expected);
  };

  async function state() {
    const { pack } = await readPackDirectory(packDirectory);
    const lock = await readLockFile(lockPath, pack.contentKey);
    if (lock.contentKey !== pack.contentKey) {
      throw new Error(`the lock file is for "${lock.contentKey}", not "${pack.contentKey}"`);
    }
    return { pack, lock };
  }

  async function linesResponse() {
    const { pack, lock } = await state();
    return {
      contentKey: pack.contentKey,
      version: pack.version,
      canRegenerate: options.regenerate !== undefined,
      lines: reviewLines(pack, lock, locale),
    };
  }

  async function decide(nodeKey: string, sha256: string, decision: 'approved' | 'rejected') {
    const { lock } = await state();
    const trust = await readTrustFile(options.trustPath);
    let next;
    try {
      next = recordReviewAndTrust(lock, trust, nodeKey, sha256, decision, now());
    } catch (error) {
      throw new HttpError(409, error instanceof Error ? error.message : String(error));
    }
    // The track's record first: a lost decision there only delays trust, never grants it.
    await writeFileAtomic(options.trustPath, serialiseTrust(next.trust));
    await writeFileAtomic(lockPath, serialiseLock(next.lock));
  }

  async function handle(request: IncomingMessage, response: ServerResponse) {
    const host = request.headers.host;
    if (host !== `127.0.0.1:${String(port)}` && host !== `localhost:${String(port)}`) {
      throw new HttpError(421, 'unexpected host');
    }
    const url = new URL(request.url ?? '/', `http://${host}`);
    const method = request.method ?? 'GET';
    const isGet = method === 'GET' || method === 'HEAD';

    if (isGet && url.pathname === '/review.js') {
      send(response, 200, 'text/javascript; charset=utf-8', reviewScript);
      return;
    }
    if (isGet && url.pathname === '/review.css') {
      send(response, 200, 'text/css; charset=utf-8', reviewStyles);
      return;
    }
    if (isGet && url.pathname === '/') {
      if (!tokenMatches(url.searchParams.get('token'))) throw new HttpError(403, 'forbidden');
      send(response, 200, 'text/html; charset=utf-8', reviewPage(token));
      return;
    }
    const media = /^\/media\/([0-9a-f]{64})\.mp3$/.exec(url.pathname);
    if (isGet && media) {
      if (!tokenMatches(url.searchParams.get('token'))) throw new HttpError(403, 'forbidden');
      const sha256 = media[1] ?? '';
      const { lock } = await state();
      // Only recordings the lock file knows about, never an arbitrary file.
      if (!Object.values(lock.entries).some((entry) => entry.output.sha256 === sha256)) {
        throw new HttpError(404, 'not found');
      }
      sendAudio(request, response, await readFile(join(packDirectory, narrationMediaPath(sha256))));
      return;
    }

    const header = request.headers['x-review-token'];
    if (!tokenMatches(Array.isArray(header) ? header[0] : header)) {
      throw new HttpError(403, 'forbidden');
    }
    const origin = request.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`) throw new HttpError(403, 'forbidden');

    if (isGet && url.pathname === '/api/lines') {
      sendJson(response, 200, await linesResponse());
      return;
    }
    if (method === 'POST' && url.pathname === '/api/review') {
      const parsed = reviewBody.safeParse(await readBody(request));
      if (!parsed.success) throw new HttpError(400, 'invalid request');
      const { nodeKey, sha256, decision } = parsed.data;
      await serialise(() => decide(nodeKey, sha256, decision));
      sendJson(response, 200, await linesResponse());
      return;
    }
    if (method === 'POST' && url.pathname === '/api/regenerate') {
      const regenerate = options.regenerate;
      if (!regenerate) throw new HttpError(404, 'regenerating is not available');
      const parsed = regenerateBody.safeParse(await readBody(request));
      if (!parsed.success) throw new HttpError(400, 'invalid request');
      const { nodeKey, sha256 } = parsed.data;
      await serialise(async () => {
        await decide(nodeKey, sha256, 'rejected');
        await regenerate(controller.signal);
      });
      sendJson(response, 200, await linesResponse());
      return;
    }
    throw new HttpError(404, 'not found');
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      const status = error instanceof HttpError ? error.status : 500;
      const message = error instanceof Error ? error.message : String(error);
      if (response.headersSent) response.destroy();
      else sendJson(response, status, { error: message });
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  port = (server.address() as AddressInfo).port;

  return {
    url: `http://127.0.0.1:${String(port)}/?token=${token}`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        controller.abort(new Error('the review page was closed'));
        server.close((error) => {
          if (error) reject(error);
          else resolve();
        });
        server.closeAllConnections();
      }),
  };
}
