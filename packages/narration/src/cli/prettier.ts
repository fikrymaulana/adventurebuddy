import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { JsonFormatter } from '../pack-writer.ts';

/** The part of Prettier's API used here; Prettier is a repository tool, not a dependency. */
interface Prettier {
  resolveConfig(path: string): Promise<Record<string, unknown> | null>;
  format(source: string, options: Record<string, unknown>): Promise<string>;
}

const repositoryRoot = resolve(import.meta.dirname, '../../../..');

/** Formats pack.json like the rest of the repository, when Prettier is installed. */
export async function prettierFormatter(): Promise<JsonFormatter | undefined> {
  try {
    const require = createRequire(resolve(repositoryRoot, 'package.json'));
    const loaded = (await import(pathToFileURL(require.resolve('prettier')).href)) as Prettier & {
      default?: Prettier;
    };
    // Prettier's package entry is CommonJS, so its functions sit on `default`.
    const prettier = loaded.default ?? loaded;
    return async (json, path) => {
      const options = (await prettier.resolveConfig(path)) ?? {};
      return prettier.format(json, { ...options, filepath: path });
    };
  } catch {
    return undefined;
  }
}
