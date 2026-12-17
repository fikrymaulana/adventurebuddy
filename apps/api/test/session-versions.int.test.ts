import { validatePack, type Pack } from '@adventure-buddy/adventure-engine';
import { ContentIntegrityError, type ContentProvider } from '@adventure-buddy/content-provider';
import { sessionViewSchema, type SessionView } from '@adventure-buddy/contracts';
import { publishContentVersion, withdrawContentVersion } from '@adventure-buddy/database';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { catalogueMetadata } from '../src/content/catalogue-metadata.ts';
import { useApi } from './integration.ts';
import { DEMO_CONTENT_ROOT } from './support.ts';

/** Two versions of the demo pack that differ only in their welcome text. */
function demoVersion(version: string, welcome: string): { pack: Pack; checksum: string } {
  const json = JSON.parse(
    readFileSync(join(DEMO_CONTENT_ROOT, 'colour-hunt/pack.json'), 'utf8'),
  ) as { version: string; strings: { en: Record<string, string> } };
  json.version = version;
  json.strings.en['welcome.text'] = welcome;
  const result = validatePack(json);
  if (!result.ok) throw new Error(result.issues.join('\n'));
  return {
    pack: result.pack,
    checksum: createHash('sha256').update(JSON.stringify(json)).digest('hex'),
  };
}

const versions = new Map([
  ['1.0.0', demoVersion('1.0.0', 'Welcome to version one.')],
  ['1.1.0', demoVersion('1.1.0', 'Welcome to version two.')],
]);

/** Serves every version at once, as private storage would; checks checksums like the real one. */
const content: ContentProvider = {
  loadPack(contentKey, version, expectedChecksum) {
    const entry = versions.get(version);
    if (contentKey !== 'colour-hunt' || !entry) return Promise.resolve(undefined);
    if (expectedChecksum !== undefined && expectedChecksum !== entry.checksum) {
      return Promise.reject(new ContentIntegrityError('checksum mismatch'));
    }
    return Promise.resolve(entry.pack);
  },
  openMedia: () => Promise.resolve(undefined),
  inspectPack: () => Promise.resolve(undefined),
};

const { send, register, db } = useApi({ content });

async function publish(version: string) {
  const entry = versions.get(version);
  if (!entry) throw new Error(version);
  return publishContentVersion(db, {
    contentKey: 'colour-hunt',
    version,
    checksum: entry.checksum,
    createdBy: 'test',
    catalogue: catalogueMetadata(entry.pack),
  });
}

async function newChild(token: string, nickname: string) {
  const response = await send({
    method: 'POST',
    url: '/api/v1/children',
    token,
    payload: { nickname, ageBand: '6-8' },
  });
  return response.json<{ id: string }>().id;
}

async function start(token: string, childProfileId: string, adventureId: string) {
  return send({
    method: 'POST',
    url: '/api/v1/adventure-sessions',
    token,
    payload: { childProfileId, adventureId },
  });
}

const text = (view: SessionView) =>
  view.step?.interaction.type === 'dialogue' ? view.step.interaction.text : undefined;

describe('content versions', () => {
  it('keeps a session on the version it started with', async () => {
    const { adventureId } = await publish('1.0.0');
    const token = await register('parent@example.test');
    const first = await newChild(token, 'Sky');
    const started = sessionViewSchema.parse((await start(token, first, adventureId)).json());
    expect(text(started)).toBe('Welcome to version one.');

    await publish('1.1.0');

    const resumed = await send({
      method: 'GET',
      url: `/api/v1/adventure-sessions/${started.session.id}`,
      token,
    });
    expect(text(sessionViewSchema.parse(resumed.json()))).toBe('Welcome to version one.');
    const restarted = await start(token, first, adventureId);
    expect(restarted.statusCode).toBe(200);
    expect(text(sessionViewSchema.parse(restarted.json()))).toBe('Welcome to version one.');

    const second = await newChild(token, 'Rain');
    const fresh = sessionViewSchema.parse((await start(token, second, adventureId)).json());
    expect(text(fresh)).toBe('Welcome to version two.');
  });

  it('ends open sessions when their version is withdrawn', async () => {
    const { adventureId } = await publish('1.0.0');
    const token = await register('parent@example.test');
    const child = await newChild(token, 'Sky');
    const started = sessionViewSchema.parse((await start(token, child, adventureId)).json());

    await withdrawContentVersion(db, { contentKey: 'colour-hunt', version: '1.0.0' });

    const after = await send({
      method: 'GET',
      url: `/api/v1/adventure-sessions/${started.session.id}`,
      token,
    });
    expect(after.json()).toMatchObject({ session: { status: 'abandoned' }, step: null });
    const restart = await start(token, child, adventureId);
    expect(restart.statusCode).toBe(404);
  });

  it('refuses to serve a pack that does not match its publication', async () => {
    const entry = versions.get('1.0.0');
    if (!entry) throw new Error('missing');
    const { adventureId } = await publishContentVersion(db, {
      contentKey: 'colour-hunt',
      version: '1.0.0',
      checksum: 'f'.repeat(64),
      createdBy: 'test',
      catalogue: catalogueMetadata(entry.pack),
    });
    const token = await register('parent@example.test');
    const child = await newChild(token, 'Sky');
    const response = await start(token, child, adventureId);
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain('checksum');
  });
});
