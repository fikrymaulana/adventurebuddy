import { createReadStream } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { ContentStore } from './store.ts';

const isMissing = (error: unknown) =>
  error instanceof Error &&
  'code' in error &&
  (error.code === 'ENOENT' || error.code === 'ENOTDIR');

/** Content from a local directory: the public demo, or a private mount outside the repo. */
export function createDirectoryStore(root: string): ContentStore {
  const base = resolve(root);

  /** Resolves inside the root only; anything else is treated as missing. */
  const inside = (path: string) => {
    const full = resolve(base, path);
    return full.startsWith(base + sep) ? full : undefined;
  };

  return {
    async read(path) {
      const full = inside(path);
      if (!full) return undefined;
      try {
        return await readFile(full);
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
    },
    async size(path) {
      const full = inside(path);
      if (!full) return undefined;
      try {
        const info = await stat(full);
        return info.isFile() ? info.size : undefined;
      } catch (error) {
        if (isMissing(error)) return undefined;
        throw error;
      }
    },
    async stream(path, range) {
      const full = inside(path);
      if (!full || (await this.size(path)) === undefined) return undefined;
      return createReadStream(full, range ? { start: range.start, end: range.end } : {});
    },
  };
}
