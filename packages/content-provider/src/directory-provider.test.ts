import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  ContentIntegrityError,
  createDirectoryContentProvider,
  packChecksum,
} from './directory-provider.ts';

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
});
