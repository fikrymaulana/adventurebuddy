import { createDirectoryStore } from './directory-store.ts';
import {
  checkMedia,
  ContentIntegrityError,
  createContentProvider,
  parsePackBytes,
  type ContentProvider,
  type VerifiedPack,
} from './provider.ts';
import { createS3Store, type S3StoreOptions } from './s3-store.ts';

export interface LoadedPack extends VerifiedPack {
  directory: string;
}

/**
 * Reads and fully validates `<directory>/pack.json`, including every media file. Throws
 * ContentIntegrityError with the list of problems; the caller decides what to report.
 */
export async function readPackDirectory(directory: string): Promise<LoadedPack> {
  const store = createDirectoryStore(directory);
  const bytes = await store.read('pack.json');
  if (!bytes) throw new ContentIntegrityError('pack.json not found');
  const verified = parsePackBytes(bytes);
  const issues = await checkMedia(store, '', verified.pack, 'full');
  if (issues.length > 0) throw new ContentIntegrityError(issues.join('\n'));
  return { ...verified, directory };
}

/**
 * Packs from a local directory: the public demo, or a private mount outside the repository
 * (ADR 0007). Media is fully checked when a version is first loaded.
 */
export function createDirectoryContentProvider(options: { root: string }): ContentProvider {
  return createContentProvider({ store: createDirectoryStore(options.root), mediaCheck: 'full' });
}

/**
 * Packs from private S3-compatible storage. Loading checks pack.json fully and media sizes;
 * media hashes are verified when a version is published (`inspectPack`).
 */
export function createS3ContentProvider(options: S3StoreOptions): ContentProvider {
  return createContentProvider({ store: createS3Store(options), mediaCheck: 'size' });
}
