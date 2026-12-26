/**
 * Narrates a content pack (ADR 0010 §3).
 * Usage: pnpm narration:generate <pack-directory> [--config <file>] [--lock <file>]
 *        [--locale en] [--post-process ffmpeg|passthrough]
 * Environment: NARRATION_FFMPEG (default: ffmpeg on the PATH), plus each engine's own variables.
 */
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { createEngines } from '../engines.ts';
import type { JsonFormatter } from '../pack-writer.ts';
import { runGenerate } from './generate-command.ts';

/** The part of Prettier's API used here; Prettier is a repository tool, not a dependency. */
interface Prettier {
  resolveConfig(path: string): Promise<Record<string, unknown> | null>;
  format(source: string, options: Record<string, unknown>): Promise<string>;
}

const repositoryRoot = resolve(import.meta.dirname, '../../../..');

/** Formats pack.json like the rest of the repository, when Prettier is installed. */
async function prettierFormatter(): Promise<JsonFormatter | undefined> {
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

const usage =
  'Usage: pnpm narration:generate <pack-directory> [--config <file>] [--lock <file>] ' +
  '[--locale en] [--post-process ffmpeg|passthrough]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    config: { type: 'string' },
    lock: { type: 'string' },
    locale: { type: 'string', default: 'en' },
    'post-process': { type: 'string', default: 'ffmpeg' },
    help: { type: 'boolean', short: 'h' },
  },
});

const [packDirectory, ...extra] = positionals;
const postProcess = values['post-process'];
if (values.help || packDirectory === undefined || extra.length > 0) {
  console.log(usage);
  process.exitCode = values.help ? 0 : 1;
} else if (values.locale !== 'en') {
  console.error('Only "en" is supported for now (ADR 0010).');
  process.exitCode = 1;
} else if (postProcess !== 'ffmpeg' && postProcess !== 'passthrough') {
  console.error('--post-process must be ffmpeg or passthrough.');
  process.exitCode = 1;
} else {
  const controller = new AbortController();
  process.once('SIGINT', () => {
    controller.abort(new Error('stopped'));
  });
  const format = await prettierFormatter();
  try {
    await runGenerate({
      packDirectory: resolve(packDirectory),
      ...(values.config ? { configPath: resolve(values.config) } : {}),
      ...(values.lock ? { lockPath: resolve(values.lock) } : {}),
      locale: 'en',
      postProcess,
      ...(process.env.NARRATION_FFMPEG ? { ffmpegPath: process.env.NARRATION_FFMPEG } : {}),
      engines: createEngines(),
      ...(format ? { format } : {}),
      log: (line) => {
        console.log(line);
      },
      signal: controller.signal,
    });
  } catch (error) {
    console.error(
      `narration:generate failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
