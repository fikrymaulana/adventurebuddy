import { readPackDirectory } from '@adventure-buddy/content-provider';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeEngine } from '../fake-engine.ts';
import { parseLock } from '../lock.ts';
import { demoPackDirectory, ffmpegAvailable } from '../test-helpers.ts';
import { runGenerate, type GenerateCommand } from './generate-command.ts';

let root: string;
let packDirectory: string;
let log: string[];

const config = (format: 'mp3' | 'wav') => ({
  schemaVersion: 1,
  defaultProfile: 'narrator',
  profiles: { narrator: { en: { engine: 'fake', settings: { format }, licence: 'test-only' } } },
});

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'narration-cli-'));
  packDirectory = join(root, 'colour-hunt');
  await cp(fileURLToPath(demoPackDirectory), packDirectory, { recursive: true });
  log = [];
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function generate(format: 'mp3' | 'wav', overrides: Partial<GenerateCommand> = {}) {
  await writeFile(join(root, 'narration.config.json'), JSON.stringify(config(format)));
  return runGenerate({
    packDirectory,
    locale: 'en',
    postProcess: format === 'mp3' ? 'passthrough' : 'ffmpeg',
    ...(process.env.NARRATION_FFMPEG ? { ffmpegPath: process.env.NARRATION_FFMPEG } : {}),
    engines: { fake: createFakeEngine() },
    log: (line) => log.push(line),
    ...overrides,
  });
}

describe('narration:generate', () => {
  it('writes a valid pack, and the lock file beside the pack, not inside it', async () => {
    const summary = await generate('mp3');
    expect(summary.lockPath).toBe(join(root, 'colour-hunt.narration.lock.json'));
    const lock = parseLock(JSON.parse(await readFile(summary.lockPath, 'utf8')));
    const { pack } = await readPackDirectory(packDirectory);
    for (const [key, node] of Object.entries(pack.nodes)) {
      const asset = node.audio === undefined ? undefined : pack.assets[node.audio];
      expect(asset?.sha256).toBe(lock.entries[key]?.output.sha256);
    }
    expect(log[0]).toBe('colour-hunt@1.0.0: 9 lines, 9 generated, 0 reused');
    expect(log).toContain('9 new line(s) need a person to approve them before publishing.');
  });

  it('reuses every line on a second run', async () => {
    await generate('mp3');
    const before = await readFile(join(packDirectory, 'pack.json'), 'utf8');
    const summary = await generate('mp3');
    expect(summary.generated).toEqual([]);
    expect(summary.reused).toHaveLength(9);
    expect(await readFile(join(packDirectory, 'pack.json'), 'utf8')).toBe(before);
  });

  it('uses a formatter for pack.json when given one', async () => {
    await generate('mp3', { format: (json) => Promise.resolve(`${json.trim()}\n\n`) });
    expect(await readFile(join(packDirectory, 'pack.json'), 'utf8')).toMatch(/}\n\n$/);
  });

  it('fails clearly without a config, and changes nothing', async () => {
    const before = await readFile(join(packDirectory, 'pack.json'), 'utf8');
    await expect(
      runGenerate({
        packDirectory,
        locale: 'en',
        postProcess: 'passthrough',
        engines: { fake: createFakeEngine() },
        log: () => undefined,
      }),
    ).rejects.toThrow(/cannot read the narration config/);
    expect(await readFile(join(packDirectory, 'pack.json'), 'utf8')).toBe(before);
  });

  it.skipIf(!ffmpegAvailable())('post-processes and checks every line with ffmpeg', async () => {
    const summary = await generate('wav');
    expect(summary.generated).toHaveLength(9);
    expect(summary.flagged).toEqual([]);
    const lock = parseLock(JSON.parse(await readFile(summary.lockPath, 'utf8')));
    expect(lock.entries.welcome?.postProcess).toMatch(/^ffmpeg-1:/);
    expect(lock.entries.welcome?.checks?.issues).toEqual([]);
    await readPackDirectory(packDirectory);
  });

  it.skipIf(!ffmpegAvailable())('reports lines that fail a check', async () => {
    await writeFile(join(root, 'narration.config.json'), JSON.stringify(config('mp3')));
    const summary = await runGenerate({
      packDirectory,
      locale: 'en',
      postProcess: 'ffmpeg',
      engines: {
        fake: {
          ...createFakeEngine(),
          // Too fast for its words: 0.1 s per word.
          parseSettings: () => ({ format: 'wav', secondsPerWord: 0.1 }),
        },
      },
      log: (line) => log.push(line),
    });
    expect(summary.flagged.length).toBeGreaterThan(0);
    expect(log.some((line) => line.includes('too short'))).toBe(true);
  });
});
