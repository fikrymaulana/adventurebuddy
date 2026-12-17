import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Readable } from 'node:stream';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createDirectoryContentProvider, readPackDirectory } from './directory-provider.ts';
import { ContentIntegrityError, packChecksum } from './provider.ts';
import { writeMediaPack } from './testing.ts';

async function drain(stream: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks);
}

const demoRoot = new URL('../../../examples/demo-content/', import.meta.url).pathname;
const demoBytes = readFileSync(join(demoRoot, 'colour-hunt/pack.json'));

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ab-content-'));
  cpSync(demoRoot, root, { recursive: true });
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function editPack(change: (pack: Record<string, unknown>) => void) {
  const file = join(root, 'colour-hunt/pack.json');
  const pack = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  change(pack);
  writeFileSync(file, JSON.stringify(pack));
}

function welcomeNode(pack: Record<string, unknown>): Record<string, unknown> {
  const node = (pack.nodes as Record<string, Record<string, unknown> | undefined>).welcome;
  if (!node) throw new Error('demo pack has no welcome node');
  return node;
}

describe('directory content provider', () => {
  it('loads the demo pack by key and version', async () => {
    const provider = createDirectoryContentProvider({ root: demoRoot });
    const pack = await provider.loadPack('colour-hunt', '1.0.0', packChecksum(demoBytes));
    expect(pack?.startNode).toBe('welcome');
  });

  it('returns nothing for an unknown pack or a different version', async () => {
    const provider = createDirectoryContentProvider({ root });
    await expect(provider.loadPack('no-such-pack', '1.0.0')).resolves.toBeUndefined();
    await expect(provider.loadPack('colour-hunt', '2.0.0')).resolves.toBeUndefined();
  });

  it.each(['../colour-hunt', 'colour-hunt/../../etc', '/etc', 'Colour-Hunt'])(
    'refuses the content key %j',
    async (key) => {
      const provider = createDirectoryContentProvider({ root });
      await expect(provider.loadPack(key, '1.0.0')).resolves.toBeUndefined();
    },
  );

  it('refuses a pack whose checksum differs from its publication', async () => {
    const provider = createDirectoryContentProvider({ root });
    await expect(provider.loadPack('colour-hunt', '1.0.0', 'f'.repeat(64))).rejects.toThrow(
      ContentIntegrityError,
    );
  });

  it('refuses an invalid pack and reports why', async () => {
    editPack((pack) => {
      welcomeNode(pack).next = 'nowhere';
    });
    const provider = createDirectoryContentProvider({ root });
    await expect(provider.loadPack('colour-hunt', '1.0.0')).rejects.toThrow(
      /unknown node "nowhere"/,
    );
  });

  it('refuses a pack whose media files are missing', async () => {
    editPack((pack) => {
      pack.assets = {
        chime: {
          kind: 'audio',
          path: `media/${'a'.repeat(16)}.mp3`,
          sha256: 'b'.repeat(64),
          bytes: 4,
        },
      };
      welcomeNode(pack).audio = 'chime';
    });
    const provider = createDirectoryContentProvider({ root });
    await expect(provider.loadPack('colour-hunt', '1.0.0')).rejects.toThrow(/not found/);
  });

  it('loads versions side by side, so pinned sessions keep their version', async () => {
    writeMediaPack(root, { version: '1.0.0', welcomeText: 'Version one.' });
    writeMediaPack(root, { version: '1.1.0', welcomeText: 'Version two.' });
    const provider = createDirectoryContentProvider({ root });
    const one = await provider.loadPack('colour-hunt', '1.0.0');
    const two = await provider.loadPack('colour-hunt', '1.1.0');
    expect(one?.strings.en?.['welcome.text']).toBe('Version one.');
    expect(two?.strings.en?.['welcome.text']).toBe('Version two.');
  });

  it.each(['1.0', '../1.0.0', '1.0.0/..', 'latest'])('refuses the version %j', async (version) => {
    const provider = createDirectoryContentProvider({ root });
    await expect(provider.loadPack('colour-hunt', version)).resolves.toBeUndefined();
  });

  it('refuses media whose content is not its declared type', async () => {
    const fixture = writeMediaPack(root, { version: '2.0.0' });
    writeFileSync(join(fixture.directory, fixture.media.welcomeImage), '<svg onload="x"/>');
    const provider = createDirectoryContentProvider({ root });
    await expect(provider.loadPack('colour-hunt', '2.0.0')).rejects.toThrow(
      /size does not match|sha256 does not match|not png/,
    );
    await expect(readPackDirectory(fixture.directory)).rejects.toThrow(/not png/);
  });
});

describe('media', () => {
  it('streams a declared file with its type and size', async () => {
    const fixture = writeMediaPack(root);
    const provider = createDirectoryContentProvider({ root });
    const media = await provider.openMedia('colour-hunt', '1.0.0', fixture.media.welcomeAudio);
    if (!media) throw new Error('missing');
    expect(media.contentType).toBe('audio/mpeg');
    expect(media.size).toBe(fixture.bytes[fixture.media.welcomeAudio]?.length);
    expect(await drain(media.body)).toEqual(fixture.bytes[fixture.media.welcomeAudio]);
  });

  it('streams a byte range', async () => {
    const fixture = writeMediaPack(root);
    const provider = createDirectoryContentProvider({ root });
    const media = await provider.openMedia('colour-hunt', '1.0.0', fixture.media.welcomeAudio, {
      start: 10,
      end: 19,
    });
    if (!media) throw new Error('missing');
    expect(media.range).toEqual({ start: 10, end: 19 });
    expect(await drain(media.body)).toEqual(
      fixture.bytes[fixture.media.welcomeAudio]?.subarray(10, 20),
    );
    await expect(
      provider.openMedia('colour-hunt', '1.0.0', fixture.media.welcomeAudio, {
        start: 0,
        end: 1_000_000,
      }),
    ).resolves.toBeUndefined();
  });

  it('serves only files the pack declares', async () => {
    const fixture = writeMediaPack(root);
    writeFileSync(join(fixture.directory, 'media', `${'e'.repeat(32)}.png`), 'not declared');
    const provider = createDirectoryContentProvider({ root });
    for (const path of [
      `media/${'e'.repeat(32)}.png`,
      'pack.json',
      '../1.0.0/pack.json',
      `media/../pack.json`,
    ]) {
      await expect(provider.openMedia('colour-hunt', '1.0.0', path)).resolves.toBeUndefined();
    }
  });

  it('verifies every media hash when inspecting a version for publication', async () => {
    const fixture = writeMediaPack(root);
    const provider = createDirectoryContentProvider({ root });
    await expect(provider.inspectPack('colour-hunt', '1.0.0')).resolves.toMatchObject({
      checksum: fixture.checksum,
    });
  });

  it('keeps a bounded number of versions in memory', async () => {
    const { createContentProvider } = await import('./provider.ts');
    const { createDirectoryStore } = await import('./directory-store.ts');
    writeMediaPack(root, { version: '1.0.0' });
    let reads = 0;
    const store = createDirectoryStore(root);
    const counting = {
      ...store,
      read: (path: string) => {
        if (path.endsWith('pack.json')) reads += 1;
        return store.read(path);
      },
    };
    const provider = createContentProvider({ store: counting, mediaCheck: 'size', cacheSize: 1 });
    await provider.loadPack('colour-hunt', '1.0.0');
    await provider.loadPack('colour-hunt', '1.0.0');
    expect(reads).toBe(1);
    await provider.loadPack('colour-hunt', '9.9.9');
    await provider.loadPack('colour-hunt', '1.0.0');
    expect(reads).toBeGreaterThan(1);
  });
});
