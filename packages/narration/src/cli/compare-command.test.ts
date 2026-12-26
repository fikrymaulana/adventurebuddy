import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { narrationConfigSchema } from '../config.ts';
import { createFakeEngine, mp3Passthrough } from '../fake-engine.ts';
import { runCompare, type CompareCommand } from './compare-command.ts';

let out: string;
beforeEach(async () => {
  out = await mkdtemp(join(tmpdir(), 'narration-compare-'));
});
afterEach(async () => {
  await rm(out, { recursive: true, force: true });
});

const config = narrationConfigSchema.parse({
  schemaVersion: 1,
  defaultProfile: 'slow',
  profiles: {
    slow: { en: { engine: 'fake', settings: { secondsPerWord: 0.6 } } },
    quick: { en: { engine: 'fake', settings: { secondsPerWord: 0.3 } } },
  },
});

const compare = (overrides: Partial<CompareCommand> = {}) =>
  runCompare({
    config,
    profiles: ['slow', 'quick'],
    lines: ['Can you find something red?', 'Well done, <explorer> & friends!'],
    locale: 'en',
    outDirectory: out,
    engines: { fake: createFakeEngine() },
    postProcessor: mp3Passthrough,
    log: () => undefined,
    random: () => 0,
    ...overrides,
  });

describe('narration:compare', () => {
  it('writes one take per profile and line under shuffled letters, with a key', async () => {
    const key = await compare();
    expect(key.lines[0]?.takes).toEqual({ A: 'quick', B: 'slow' });
    expect((await readdir(out)).sort()).toEqual([
      'index.html',
      'key.json',
      'line-01-A.mp3',
      'line-01-B.mp3',
      'line-02-A.mp3',
      'line-02-B.mp3',
    ]);
    expect(JSON.parse(await readFile(join(out, 'key.json'), 'utf8'))).toEqual(key);
  });

  it('keeps profile names off the page until revealed, and escapes line text', async () => {
    await compare();
    const page = await readFile(join(out, 'index.html'), 'utf8');
    expect(page).not.toMatch(/"(?:quick|slow)"/);
    expect(page).toContain('Well done, &lt;explorer&gt; &amp; friends!');
  });

  it('checks every profile before making anything', async () => {
    await expect(compare({ profiles: ['slow', 'missing'] })).rejects.toThrow('profile "missing"');
    await expect(compare({ profiles: ['slow'] })).rejects.toThrow('2 to 6 profiles');
    expect(await readdir(out)).toEqual([]);
  });

  it('never writes into a folder that has files', async () => {
    await writeFile(join(out, 'notes.txt'), 'keep me');
    await expect(compare()).rejects.toThrow('is not empty');
    expect(await readdir(out)).toEqual(['notes.txt']);
  });
});
