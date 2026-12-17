import {
  hasMediaSignature,
  keySchema,
  mediaExtension,
  validatePack,
  type ContentProvider,
  type Pack,
} from '@adventure-buddy/adventure-engine';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

/** A pack on disk is broken or does not match its published checksum. Never shown to users. */
export class ContentIntegrityError extends Error {
  override readonly name = 'ContentIntegrityError';
}

export function packChecksum(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}

/** Problems with the media files a pack declares: missing, wrong size or wrong hash. */
export async function checkAssetFiles(packDirectory: string, pack: Pack): Promise<string[]> {
  const issues: string[] = [];
  for (const [key, asset] of Object.entries(pack.assets)) {
    try {
      const bytes = await readFile(join(packDirectory, asset.path));
      if (bytes.length !== asset.bytes) issues.push(`assets.${key}: size does not match`);
      if (packChecksum(bytes) !== asset.sha256) issues.push(`assets.${key}: sha256 does not match`);
      const extension = mediaExtension(asset.path);
      if (extension && !hasMediaSignature(extension, bytes)) {
        issues.push(`assets.${key}: file content is not ${extension}`);
      }
    } catch {
      issues.push(`assets.${key}: file ${asset.path} not found`);
    }
  }
  return issues;
}

export interface LoadedPack {
  pack: Pack;
  checksum: string;
  directory: string;
}

/**
 * Reads and fully validates `<directory>/pack.json`, including its media files. Throws
 * ContentIntegrityError with the list of problems; the caller decides what to report.
 */
export async function readPackDirectory(directory: string): Promise<LoadedPack> {
  const bytes = await readFile(join(directory, 'pack.json'));
  let json: unknown;
  try {
    json = JSON.parse(bytes.toString('utf8'));
  } catch {
    throw new ContentIntegrityError('pack.json is not valid JSON');
  }
  const result = validatePack(json);
  if (!result.ok) throw new ContentIntegrityError(result.issues.join('\n'));
  const assetIssues = await checkAssetFiles(directory, result.pack);
  if (assetIssues.length > 0) throw new ContentIntegrityError(assetIssues.join('\n'));
  return { pack: result.pack, checksum: packChecksum(bytes), directory };
}

/**
 * Serves packs from `<root>/<contentKey>/pack.json`: the public demo content, or a private
 * content mount outside the repository in development (ADR 0006). Packs are immutable, so each
 * is read and validated once and then cached.
 */
export function createDirectoryContentProvider(options: { root: string }): ContentProvider {
  const root = resolve(options.root);
  const cache = new Map<string, Promise<LoadedPack | undefined>>();

  async function load(contentKey: string): Promise<LoadedPack | undefined> {
    const directory = resolve(root, contentKey);
    // Keys are validated, but check the path stays inside the root anyway.
    if (!directory.startsWith(root + sep)) return undefined;
    try {
      return await readPackDirectory(directory);
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
      throw error;
    }
  }

  return {
    async loadPack(contentKey, version, expectedChecksum) {
      if (!keySchema.safeParse(contentKey).success) return undefined;
      let entry = cache.get(contentKey);
      if (!entry) {
        entry = load(contentKey);
        cache.set(contentKey, entry);
        // Do not cache failures: a fixed pack should load without a restart.
        entry.catch(() => cache.delete(contentKey));
      }
      const loaded = await entry;
      if (loaded?.pack.contentKey !== contentKey || loaded.pack.version !== version) {
        return undefined;
      }
      if (expectedChecksum !== undefined && loaded.checksum !== expectedChecksum) {
        throw new ContentIntegrityError('pack checksum does not match its publication');
      }
      return loaded.pack;
    },
  };
}
