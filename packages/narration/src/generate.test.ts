import type { Pack } from '@adventure-buddy/adventure-engine';
import { describe, expect, it } from 'vitest';
import type { SpeechEngine } from './engine.ts';
import { createFakeEngine, mp3Passthrough } from './fake-engine.ts';
import { generateNarration, type GenerateOptions, type GenerateResult } from './generate.ts';
import type { NarrationLock } from './lock.ts';
import { demoPack, fakeConfig } from './test-helpers.ts';

const at = new Date('2026-12-26T10:00:00.000Z');

function run(overrides: Partial<GenerateOptions> = {}, stored = new Set<string>()) {
  return generateNarration({
    pack: demoPack(),
    locale: 'en',
    config: fakeConfig(),
    engines: { fake: createFakeEngine() },
    postProcessor: mp3Passthrough,
    hasMedia: (sha256) => Promise.resolve(stored.has(sha256)),
    now: () => at,
    ...overrides,
  });
}

/** Runs again on the result of `first`, with its media stored. */
const rerun = (first: GenerateResult, overrides: Partial<GenerateOptions> = {}) =>
  run({ pack: first.pack, lock: first.lock, ...overrides }, new Set(first.media.keys()));

function withReview(lock: NarrationLock, node: string, state: 'approved' | 'rejected') {
  const copy = structuredClone(lock);
  const entry = copy.entries[node];
  if (!entry) throw new Error(`no entry for ${node}`);
  entry.review = { state, at: at.toISOString() };
  return copy;
}

const versioned = (version: string): SpeechEngine => {
  const fake = createFakeEngine();
  return { ...fake, describe: () => Promise.resolve({ id: 'fake', version, formats: ['mp3'] }) };
};

describe('generateNarration', () => {
  it('narrates every node of the demo pack with a valid, referenced recording', async () => {
    const result = await run();
    const nodes = Object.entries(result.pack.nodes);
    expect(result.generated).toHaveLength(nodes.length);
    for (const [key, node] of nodes) {
      const asset = node.audio === undefined ? undefined : result.pack.assets[node.audio];
      expect(asset, key).toMatchObject({ kind: 'audio' });
      expect(result.media.has(asset?.sha256 ?? '')).toBe(true);
    }
    expect(result.lock.entries['pick-colour']).toMatchObject({
      profile: 'dragon',
      engine: { id: 'fake', version: '1' },
      review: { state: 'generated', at: at.toISOString() },
    });
  });

  it('records the licence of the voice that made each line', async () => {
    const config = fakeConfig({ characters: {} });
    const result = await run({ config });
    expect(result.lock.entries.welcome?.licence).toBe('test-only');
  });

  it('reuses unchanged lines and keeps their review', async () => {
    const first = await run();
    const second = await rerun(first, { lock: withReview(first.lock, 'welcome', 'approved') });
    expect(second.generated).toEqual([]);
    expect(second.media.size).toBe(0);
    expect(second.lock.entries.welcome?.review.state).toBe('approved');
    expect(second.pack).toEqual(first.pack);
  });

  it('regenerates a line whose recording is missing from storage', async () => {
    const first = await run();
    const second = await run({ pack: first.pack, lock: first.lock });
    expect(second.generated).toHaveLength(first.generated.length);
  });

  it('regenerates only the line whose text changed, and asks for review again', async () => {
    const first = await run();
    const pack: Pack = structuredClone(first.pack);
    const strings = pack.strings.en ?? {};
    strings['welcome.text'] = 'Hello, explorer! Shall we play?';
    const second = await rerun(first, {
      pack,
      lock: withReview(first.lock, 'welcome', 'approved'),
    });
    expect(second.generated).toEqual(['welcome']);
    expect(second.lock.entries.welcome).toMatchObject({
      text: 'Hello, explorer! Shall we play?',
      review: { state: 'generated' },
    });
  });

  it('speaks lexicon words as written, and regenerates only the lines a lexicon change touches', async () => {
    const first = await run();
    const config = fakeConfig({ lexicon: { en: [{ word: 'explorer', say: 'ex-plor-er' }] } });
    const second = await rerun(first, { config });
    expect(second.generated).toContain('welcome');
    expect(second.reused.length).toBeGreaterThan(0);
    expect(second.lock.entries.welcome).toMatchObject({
      text: expect.stringContaining('Hello, explorer!') as string,
      spoken: expect.stringContaining('Hello, ex-plor-er!') as string,
    });
    for (const key of second.reused) expect(second.lock.entries[key]?.spoken).toBeUndefined();
  });

  it('gives a rejected line another take with a new seed', async () => {
    const first = await run();
    const second = await rerun(first, { lock: withReview(first.lock, 'finish', 'rejected') });
    expect(second.generated).toEqual(['finish']);
    expect(second.lock.entries.finish?.seed).toBe(1);
    expect(second.lock.entries.finish?.output.sha256).not.toBe(
      first.lock.entries.finish?.output.sha256,
    );
  });

  it('regenerates everything when the engine version changes', async () => {
    const first = await run();
    const second = await rerun(first, { engines: { fake: versioned('2') } });
    expect(second.generated).toHaveLength(first.generated.length);
    expect(second.lock.entries.welcome?.engine.version).toBe('2');
  });

  it('drops lock entries for nodes that no longer exist', async () => {
    const first = await run();
    const lock = structuredClone(first.lock);
    const welcome = lock.entries.welcome;
    if (!welcome) throw new Error('expected an entry');
    lock.entries['old-node'] = welcome;
    const second = await rerun(first, { lock });
    expect(Object.keys(second.lock.entries)).not.toContain('old-node');
  });

  it('keeps hand-made recordings untouched', async () => {
    const pack = demoPack();
    const handMade = (await run()).pack.assets;
    const [, asset] = Object.entries(handMade)[0] ?? [];
    if (!asset || !pack.nodes.welcome) throw new Error('expected an asset');
    pack.assets['studio-welcome'] = asset;
    pack.nodes.welcome.audio = 'studio-welcome';
    const result = await run({ pack });
    expect(result.pack.nodes.welcome?.audio).toBe('studio-welcome');
    expect(result.pack.assets['studio-welcome']).toEqual(asset);
    expect(result.generated).not.toContain('welcome');
  });

  it('names the node when an engine is missing or fails', async () => {
    await expect(run({ engines: {} })).rejects.toThrow(/node "welcome": no engine "fake"/);
    const failing: SpeechEngine = {
      ...createFakeEngine(),
      synthesize: () => Promise.reject(new Error('model not found')),
    };
    await expect(run({ engines: { fake: failing } })).rejects.toThrow(
      /node "welcome": model not found/,
    );
  });

  it('rejects voice settings the adapter does not know', async () => {
    const config = fakeConfig({
      profiles: { narrator: { en: { engine: 'fake', settings: { pitch: 3 } } } },
      characters: {},
    });
    await expect(run({ config })).rejects.toThrow();
  });

  it('refuses a lock file from another pack', async () => {
    const lock: NarrationLock = { schemaVersion: 1, contentKey: 'other-pack', entries: {} };
    await expect(run({ lock })).rejects.toThrow(/"other-pack"/);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    controller.abort(new Error('stopped'));
    await expect(run({ signal: controller.signal })).rejects.toThrow('stopped');
  });
});
