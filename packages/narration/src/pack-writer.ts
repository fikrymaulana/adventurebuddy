import { validatePack, type Pack } from '@adventure-buddy/adventure-engine';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { sha256Hex } from './canonical.ts';
import { NARRATION_ASSET_PREFIX } from './extract.ts';

export interface Recording {
  sha256: string;
  bytes: number;
}

export const narrationMediaPath = (sha256: string) => `media/${sha256}.mp3`;

/**
 * Returns a copy of the pack whose narrated nodes point at the given recordings. Assets this
 * package made before are replaced; hand-made assets are never touched. The result is fully
 * validated again.
 */
export function applyNarration(pack: Pack, recordings: ReadonlyMap<string, Recording>): Pack {
  const next = structuredClone(pack);
  next.assets = Object.fromEntries(
    Object.entries(next.assets).filter(([key]) => !key.startsWith(NARRATION_ASSET_PREFIX)),
  );
  for (const node of Object.values(next.nodes)) {
    if (node.audio?.startsWith(NARRATION_ASSET_PREFIX)) delete node.audio;
  }
  for (const [nodeKey, recording] of recordings) {
    const node = next.nodes[nodeKey];
    if (!node) throw new Error(`unknown node "${nodeKey}"`);
    if (node.audio !== undefined) throw new Error(`node "${nodeKey}" has a hand-made recording`);
    const key = `${NARRATION_ASSET_PREFIX}${recording.sha256.slice(0, 16)}`;
    next.assets[key] = {
      kind: 'audio',
      path: narrationMediaPath(recording.sha256),
      sha256: recording.sha256,
      bytes: recording.bytes,
    };
    node.audio = key;
  }
  const result = validatePack(next);
  if (!result.ok) throw new Error(`narrated pack is invalid:\n${result.issues.join('\n')}`);
  return result.pack;
}

/**
 * Writes new media files, then `pack.json` last and atomically, so a failure never leaves a
 * pack pointing at files that are not there. Existing media is checked, never overwritten.
 */
export async function writeNarratedPack(
  directory: string,
  pack: Pack,
  media: ReadonlyMap<string, Uint8Array>,
  options: { format?: JsonFormatter } = {},
): Promise<void> {
  await mkdir(join(directory, 'media'), { recursive: true });
  for (const [sha256, bytes] of media) {
    if (sha256Hex(bytes) !== sha256) throw new Error(`media ${sha256} does not match its hash`);
    const path = join(directory, narrationMediaPath(sha256));
    try {
      await writeFile(path, bytes, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      if (sha256Hex(await readFile(path)) !== sha256) {
        throw new Error(`${path} exists with different content`, { cause: error });
      }
    }
  }
  const target = join(directory, 'pack.json');
  const json = `${JSON.stringify(pack, null, 2)}\n`;
  await writeFileAtomic(target, options.format ? await options.format(json, target) : json);
}

/** Formats JSON text for a file, for example with the repository's Prettier settings. */
export type JsonFormatter = (json: string, path: string) => Promise<string>;

/** Writes a sibling temporary file, then renames it over the target. */
export async function writeFileAtomic(path: string, content: string): Promise<void> {
  const temporary = `${path}.${String(process.pid)}.tmp`;
  await writeFile(temporary, content);
  await rename(temporary, path);
}
