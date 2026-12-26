import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFakeEngine } from '../fake-engine.ts';
import { parseLock, serialiseLock } from '../lock.ts';
import { recordReview } from '../review.ts';
import { demoPackDirectory } from '../test-helpers.ts';
import { runGenerate } from './generate-command.ts';
import { packDirectories, verifyNarration } from './verify-command.ts';

let root: string;
let packDirectory: string;
const lockPath = () => join(root, 'colour-hunt.narration.lock.json');

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'narration-verify-'));
  packDirectory = join(root, 'colour-hunt');
  await cp(fileURLToPath(demoPackDirectory), packDirectory, { recursive: true });
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function narrate() {
  await writeFile(
    join(root, 'narration.config.json'),
    JSON.stringify({
      schemaVersion: 1,
      defaultProfile: 'narrator',
      profiles: { narrator: { en: { engine: 'fake', settings: { format: 'mp3' } } } },
    }),
  );
  await runGenerate({
    packDirectory,
    locale: 'en',
    postProcess: 'passthrough',
    engines: { fake: createFakeEngine() },
    log: () => undefined,
  });
}

describe('narration:verify', () => {
  it('fails a pack without a lock file', async () => {
    const result = await verifyNarration(packDirectory, 'en');
    expect(result.problems).toEqual([`no lock file at ${lockPath()}`]);
  });

  it('fails until every line is approved, then passes', async () => {
    await narrate();
    expect((await verifyNarration(packDirectory, 'en')).problems).toHaveLength(9);

    let lock = parseLock(JSON.parse(await readFile(lockPath(), 'utf8')));
    for (const [key, entry] of Object.entries(lock.entries)) {
      lock = recordReview(lock, key, entry.output.sha256, 'approved');
    }
    await writeFile(lockPath(), serialiseLock(lock));
    expect(await verifyNarration(packDirectory, 'en')).toEqual({
      directory: packDirectory,
      contentKey: 'colour-hunt',
      problems: [],
    });
  });

  it('reports an invalid pack instead of throwing', async () => {
    await writeFile(join(packDirectory, 'pack.json'), '{}');
    const result = await verifyNarration(packDirectory, 'en');
    expect(result.problems).toHaveLength(1);
    expect(result.contentKey).toBeUndefined();
  });

  it('finds packs inside a folder', () => {
    expect(packDirectories(root)).toEqual([packDirectory]);
    expect(packDirectories(packDirectory)).toEqual([packDirectory]);
  });
});
