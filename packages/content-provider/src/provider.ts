import {
  hasMediaSignature,
  keySchema,
  MEDIA_TYPES,
  mediaExtension,
  validatePack,
  type Pack,
} from '@adventure-buddy/adventure-engine';
import { createHash } from 'node:crypto';
import type { Readable } from 'node:stream';
import type { ByteRange, ContentStore } from './store.ts';

/** A pack is broken or does not match its publication. Never shown to users. */
export class ContentIntegrityError extends Error {
  override readonly name = 'ContentIntegrityError';
}

export function packChecksum(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

export interface MediaObject {
  body: Readable;
  /** Size of the whole file. */
  size: number;
  contentType: string;
  /** Present when only part of the file is streamed. */
  range?: ByteRange;
}

export interface VerifiedPack {
  pack: Pack;
  checksum: string;
}

/** Loads immutable, validated pack versions and their media (ADR 0006, ADR 0007). */
export interface ContentProvider {
  /** A published version, checked against its checksum when one is given; undefined if absent. */
  loadPack(
    contentKey: string,
    version: string,
    expectedChecksum?: string,
  ): Promise<Pack | undefined>;
  /** One media file declared by that version's pack, optionally a byte range of it. */
  openMedia(
    contentKey: string,
    version: string,
    path: string,
    range?: ByteRange,
  ): Promise<MediaObject | undefined>;
  /** Reads and verifies everything, including every media file's hash: for publishing. */
  inspectPack(contentKey: string, version: string): Promise<VerifiedPack | undefined>;
}

const VERSION_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+$/;

/** How thoroughly media is checked when a pack is loaded for serving. */
export type MediaCheck =
  /** Read every file: size, hash and file type (local directories). */
  | 'full'
  /** Only that each file exists with the declared size (object storage; publishing checks all). */
  | 'size';

/** Validates pack.json bytes; throws ContentIntegrityError listing every problem. */
export function parsePackBytes(bytes: Uint8Array): VerifiedPack {
  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(bytes).toString('utf8'));
  } catch {
    throw new ContentIntegrityError('pack.json is not valid JSON');
  }
  const result = validatePack(json);
  if (!result.ok) throw new ContentIntegrityError(result.issues.join('\n'));
  return { pack: result.pack, checksum: packChecksum(bytes) };
}

/** Problems with the media a pack declares, read from `<base>/<asset path>`. */
export async function checkMedia(
  store: ContentStore,
  base: string,
  pack: Pack,
  mode: MediaCheck,
): Promise<string[]> {
  const issues: string[] = [];
  for (const [key, asset] of Object.entries(pack.assets)) {
    const path = `${base}${asset.path}`;
    if (mode === 'size') {
      const size = await store.size(path);
      if (size === undefined) issues.push(`assets.${key}: file ${asset.path} not found`);
      else if (size !== asset.bytes) issues.push(`assets.${key}: size does not match`);
      continue;
    }
    const bytes = await store.read(path);
    if (!bytes) {
      issues.push(`assets.${key}: file ${asset.path} not found`);
      continue;
    }
    if (bytes.length !== asset.bytes) issues.push(`assets.${key}: size does not match`);
    if (packChecksum(bytes) !== asset.sha256) issues.push(`assets.${key}: sha256 does not match`);
    const extension = mediaExtension(asset.path);
    if (extension && !hasMediaSignature(extension, bytes)) {
      issues.push(`assets.${key}: file content is not ${extension}`);
    }
  }
  return issues;
}

interface Loaded extends VerifiedPack {
  /** Prefix of the version's directory in the store, ending in `/`. */
  base: string;
}

/** Packs kept in memory per API instance; least recently used are evicted. */
const DEFAULT_CACHE_SIZE = 50;

/**
 * A provider over any store. Looks for `<key>/<version>/pack.json` (ADR 0007 §1), then the flat
 * demo layout `<key>/pack.json` if its version matches. Each version is validated once and
 * cached; failures are not cached, so a fixed pack loads without a restart.
 */
export function createContentProvider(options: {
  store: ContentStore;
  mediaCheck: MediaCheck;
  cacheSize?: number;
}): ContentProvider {
  const { store } = options;
  const cacheSize = options.cacheSize ?? DEFAULT_CACHE_SIZE;
  const cache = new Map<string, Promise<Loaded | undefined>>();

  async function read(contentKey: string, version: string, mode: MediaCheck) {
    if (!keySchema.safeParse(contentKey).success || !VERSION_PATTERN.test(version)) {
      return undefined;
    }
    for (const base of [`${contentKey}/${version}/`, `${contentKey}/`]) {
      const bytes = await store.read(`${base}pack.json`);
      if (!bytes) continue;
      const verified = parsePackBytes(bytes);
      if (verified.pack.contentKey !== contentKey || verified.pack.version !== version) continue;
      const issues = await checkMedia(store, base, verified.pack, mode);
      if (issues.length > 0) throw new ContentIntegrityError(issues.join('\n'));
      return { ...verified, base };
    }
    return undefined;
  }

  function load(contentKey: string, version: string): Promise<Loaded | undefined> {
    const id = `${contentKey}@${version}`;
    let entry = cache.get(id);
    if (entry) {
      cache.delete(id);
    } else {
      entry = read(contentKey, version, options.mediaCheck);
      entry.catch(() => cache.delete(id));
    }
    cache.set(id, entry);
    while (cache.size > cacheSize) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cache.delete(oldest);
    }
    return entry;
  }

  return {
    async loadPack(contentKey, version, expectedChecksum) {
      const loaded = await load(contentKey, version);
      if (!loaded) return undefined;
      if (expectedChecksum !== undefined && loaded.checksum !== expectedChecksum) {
        throw new ContentIntegrityError('pack checksum does not match its publication');
      }
      return loaded.pack;
    },

    async openMedia(contentKey, version, path, range) {
      const loaded = await load(contentKey, version);
      // Only files the pack declares; never arbitrary paths.
      const asset = loaded && Object.values(loaded.pack.assets).find((a) => a.path === path);
      const extension = asset && mediaExtension(asset.path);
      if (!loaded || !asset || !extension) return undefined;
      if (range && (range.start > range.end || range.end >= asset.bytes)) return undefined;
      const body = await store.stream(`${loaded.base}${asset.path}`, range);
      if (!body) return undefined;
      return {
        body,
        size: asset.bytes,
        contentType: MEDIA_TYPES[extension].contentType,
        ...(range ? { range } : {}),
      };
    },

    async inspectPack(contentKey, version) {
      const loaded = await read(contentKey, version, 'full');
      return loaded && { pack: loaded.pack, checksum: loaded.checksum };
    },
  };
}
