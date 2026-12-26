/**
 * Renders the same lines through several voice profiles for blind listening (ADR 0010 §5).
 * Usage: pnpm narration:compare --config <file> --profiles a,b[,c] --out <new folder>
 *        (--pack <pack-directory> [--count 10] | --text "…" [--text "…"])
 * Paid engines (elevenlabs) are charged for every line of every profile.
 */
import { readPackDirectory } from '@adventure-buddy/content-provider';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { narrationConfigSchema } from '../config.ts';
import { createEngines } from '../engines.ts';
import { extractLines } from '../extract.ts';
import { createFfmpegPostProcessor } from '../ffmpeg.ts';
import { runCompare } from './compare-command.ts';
import { readJson } from './files.ts';

const usage =
  'Usage: pnpm narration:compare --config <file> --profiles a,b[,c] --out <new folder> ' +
  '(--pack <pack-directory> [--count 10] | --text "…" [--text "…"])';

const { values } = parseArgs({
  options: {
    config: { type: 'string' },
    profiles: { type: 'string' },
    out: { type: 'string' },
    pack: { type: 'string' },
    count: { type: 'string', default: '10' },
    text: { type: 'string', multiple: true },
    help: { type: 'boolean', short: 'h' },
  },
});

const count = Number(values.count);
const texts = values.text ?? [];
if (values.help || !values.config || !values.profiles || !values.out) {
  console.log(usage);
  process.exitCode = values.help ? 0 : 1;
} else if ((values.pack === undefined) === (texts.length === 0)) {
  console.error('Give either --pack or --text.');
  process.exitCode = 1;
} else if (!Number.isInteger(count) || count < 1 || count > 30) {
  console.error('--count must be from 1 to 30.');
  process.exitCode = 1;
} else {
  const controller = new AbortController();
  process.once('SIGINT', () => {
    controller.abort(new Error('stopped'));
  });
  try {
    const config = narrationConfigSchema.parse(
      await readJson(resolve(values.config), 'narration config'),
    );
    let lines = texts;
    if (values.pack !== undefined) {
      const { pack } = await readPackDirectory(resolve(values.pack));
      lines = extractLines(pack, 'en')
        .slice(0, count)
        .map((line) => line.text);
    }
    await runCompare({
      config,
      profiles: values.profiles.split(',').map((profile) => profile.trim()),
      lines,
      locale: 'en',
      outDirectory: resolve(values.out),
      engines: createEngines(),
      postProcessor: createFfmpegPostProcessor(
        process.env.NARRATION_FFMPEG ? { ffmpegPath: process.env.NARRATION_FFMPEG } : {},
      ),
      log: (line) => {
        console.log(line);
      },
      signal: controller.signal,
    });
  } catch (error) {
    console.error(
      `narration:compare failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
