/**
 * Opens a local page to listen to, approve and reject a pack's narration (ADR 0010 §4).
 * Usage: pnpm narration:review <pack-directory> [--lock <file>] [--config <file>] [--trust <file>]
 *        [--port <n>] [--post-process ffmpeg|passthrough]
 * "New take" on the page is offered when a narration config is found.
 */
import { readPackDirectory } from '@adventure-buddy/content-provider';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createEngines } from '../engines.ts';
import { runGenerate } from './generate-command.ts';
import { defaultConfigPath, defaultLockPath, defaultTrustPath, exists } from './files.ts';
import { prettierFormatter } from './prettier.ts';
import { startReviewServer } from './review-server.ts';

const usage =
  'Usage: pnpm narration:review <pack-directory> [--lock <file>] [--config <file>] [--trust <file>] ' +
  '[--port <n>] [--post-process ffmpeg|passthrough]';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    lock: { type: 'string' },
    config: { type: 'string' },
    trust: { type: 'string' },
    port: { type: 'string', default: '0' },
    'post-process': { type: 'string', default: 'ffmpeg' },
    help: { type: 'boolean', short: 'h' },
  },
});

const [target, ...extra] = positionals;
const postProcess = values['post-process'];
const port = Number(values.port);
if (values.help || target === undefined || extra.length > 0) {
  console.log(usage);
  process.exitCode = values.help ? 0 : 1;
} else if (!Number.isInteger(port) || port < 0 || port > 65535) {
  console.error('--port must be a port number.');
  process.exitCode = 1;
} else if (postProcess !== 'ffmpeg' && postProcess !== 'passthrough') {
  console.error('--post-process must be ffmpeg or passthrough.');
  process.exitCode = 1;
} else {
  try {
    const packDirectory = resolve(target);
    const { pack } = await readPackDirectory(packDirectory);
    const lockPath = values.lock
      ? resolve(values.lock)
      : defaultLockPath(packDirectory, pack.contentKey);
    const configPath = values.config ? resolve(values.config) : defaultConfigPath(packDirectory);
    const trustPath = values.trust ? resolve(values.trust) : defaultTrustPath(packDirectory);
    const canRegenerate = await exists(configPath);
    const format = await prettierFormatter();

    const server = await startReviewServer({
      packDirectory,
      lockPath,
      trustPath,
      locale: 'en',
      port,
      ...(canRegenerate
        ? {
            regenerate: async (signal: AbortSignal) => {
              await runGenerate({
                packDirectory,
                configPath,
                lockPath,
                trustPath,
                locale: 'en',
                postProcess,
                ...(process.env.NARRATION_FFMPEG
                  ? { ffmpegPath: process.env.NARRATION_FFMPEG }
                  : {}),
                engines: createEngines(),
                ...(format ? { format } : {}),
                log: (line) => {
                  console.log(line);
                },
                signal,
              });
            },
          }
        : {}),
    });
    console.log(`Reviewing ${pack.contentKey}@${pack.version}`);
    console.log(`Lock file: ${lockPath}`);
    if (!canRegenerate) console.log(`No narration config at ${configPath}: "New take" is off.`);
    console.log(`Open ${server.url}`);
    console.log('Press Ctrl+C to stop.');
    process.once('SIGINT', () => {
      void server.close();
    });
  } catch (error) {
    console.error(
      `narration:review failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
