import { readPackDirectory } from '@adventure-buddy/content-provider';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeEngine, mp3Passthrough } from './fake-engine.ts';
import { generateNarration } from './generate.ts';
import { applyNarration, narrationMediaPath, writeNarratedPack } from './pack-writer.ts';
import { demoPack, demoPackDirectory, fakeConfig } from './test-helpers.ts';

let directory: string;

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'narration-'));
  await cp(fileURLToPath(demoPackDirectory), directory, { recursive: true });
});
afterEach(async () => {
  await rm(directory, { recursive: true, force: true });
});

const generate = () =>
  generateNarration({
    pack: demoPack(),
    locale: 'en',
    config: fakeConfig(),
    engines: { fake: createFakeEngine() },
    postProcessor: mp3Passthrough,
    hasMedia: () => Promise.resolve(false),
  });

describe('writeNarratedPack', () => {
  it('writes a pack that the content validator accepts, media included', async () => {
    const result = await generate();
    await writeNarratedPack(directory, result.pack, result.media);
    const loaded = await readPackDirectory(directory);
    expect(loaded.pack).toEqual(result.pack);
  });

  it('refuses media whose bytes do not match their hash', async () => {
    const result = await generate();
    const [sha256] = result.media.keys();
    if (!sha256) throw new Error('expected media');
    const wrong = new Map([[sha256, new Uint8Array([1, 2, 3])]]);
    await expect(writeNarratedPack(directory, result.pack, wrong)).rejects.toThrow(/hash/);
  });

  it('never overwrites an existing file with different content, and leaves pack.json alone', async () => {
    const result = await generate();
    const [sha256] = result.media.keys();
    if (!sha256) throw new Error('expected media');
    const before = await readFile(join(directory, 'pack.json'), 'utf8');
    await mkdir(join(directory, 'media'), { recursive: true });
    await writeFile(join(directory, narrationMediaPath(sha256)), 'tampered');
    await expect(writeNarratedPack(directory, result.pack, result.media)).rejects.toThrow(
      /different content/,
    );
    expect(await readFile(join(directory, 'pack.json'), 'utf8')).toBe(before);
  });
});

describe('applyNarration', () => {
  it('refuses unknown nodes', () => {
    const recordings = new Map([['no-such-node', { sha256: 'a'.repeat(64), bytes: 1 }]]);
    expect(() => applyNarration(demoPack(), recordings)).toThrow(/unknown node/);
  });

  it('replaces its own earlier assets instead of piling them up', async () => {
    const first = await generate();
    const again = applyNarration(first.pack, new Map());
    expect(Object.keys(again.assets)).toEqual([]);
    expect(Object.values(again.nodes).every((node) => node.audio === undefined)).toBe(true);
  });
});
