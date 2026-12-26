import { readPackDirectory } from '@adventure-buddy/content-provider';
import { access, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { narrationConfigSchema } from '../config.ts';
import type { PostProcessor, RecordingInspector, SpeechEngine } from '../engine.ts';
import type { NarrationLocale } from '../extract.ts';
import { mp3Passthrough } from '../fake-engine.ts';
import { createFfmpegInspector, createFfmpegPostProcessor } from '../ffmpeg.ts';
import { generateNarration } from '../generate.ts';
import { parseLock, serialiseLock, type NarrationLock } from '../lock.ts';
import {
  narrationMediaPath,
  writeFileAtomic,
  writeNarratedPack,
  type JsonFormatter,
} from '../pack-writer.ts';

export interface GenerateCommand {
  packDirectory: string;
  /** Default: `narration.config.json` beside the pack directory. */
  configPath?: string;
  /** Default: `<contentKey>.narration.lock.json` beside the pack directory, never inside it. */
  lockPath?: string;
  locale: NarrationLocale;
  /** `passthrough` skips ffmpeg and the checks; only for engines that already write mp3. */
  postProcess: 'ffmpeg' | 'passthrough';
  ffmpegPath?: string;
  engines: Readonly<Record<string, SpeechEngine>>;
  format?: JsonFormatter;
  log: (line: string) => void;
  signal?: AbortSignal;
}

export interface GenerateSummary {
  lockPath: string;
  generated: string[];
  reused: string[];
  flagged: string[];
}

async function readJson(path: string, what: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (error) {
    throw new Error(`cannot read the ${what} at ${path}`, { cause: error });
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`the ${what} at ${path} is not valid JSON`, { cause: error });
  }
}

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

/** `narration:generate`: narrates one pack and writes its media, pack.json and lock file. */
export async function runGenerate(command: GenerateCommand): Promise<GenerateSummary> {
  const { packDirectory, log } = command;
  const { pack } = await readPackDirectory(packDirectory);
  const parent = dirname(packDirectory);
  const configPath = command.configPath ?? join(parent, 'narration.config.json');
  const lockPath = command.lockPath ?? join(parent, `${pack.contentKey}.narration.lock.json`);

  const config = narrationConfigSchema.parse(await readJson(configPath, 'narration config'));
  const lock: NarrationLock | undefined = (await exists(lockPath))
    ? parseLock(await readJson(lockPath, 'narration lock file'))
    : undefined;

  let postProcessor: PostProcessor = mp3Passthrough;
  let inspector: RecordingInspector | undefined;
  if (command.postProcess === 'ffmpeg') {
    const ffmpeg = command.ffmpegPath === undefined ? {} : { ffmpegPath: command.ffmpegPath };
    postProcessor = createFfmpegPostProcessor(ffmpeg);
    inspector = createFfmpegInspector(ffmpeg);
  }

  const result = await generateNarration({
    pack,
    locale: command.locale,
    config,
    engines: command.engines,
    postProcessor,
    ...(inspector ? { inspector } : {}),
    ...(lock ? { lock } : {}),
    hasMedia: (sha256) => exists(join(packDirectory, narrationMediaPath(sha256))),
    ...(command.signal ? { signal: command.signal } : {}),
  });

  await writeNarratedPack(packDirectory, result.pack, result.media, {
    ...(command.format ? { format: command.format } : {}),
  });
  // Written after the pack: if this fails, the next run regenerates instead of trusting stale data.
  await writeFileAtomic(lockPath, serialiseLock(result.lock));

  const total = result.generated.length + result.reused.length;
  log(
    `${pack.contentKey}@${pack.version}: ${String(total)} lines, ` +
      `${String(result.generated.length)} generated, ${String(result.reused.length)} reused`,
  );
  const width = Math.max(0, ...result.generated.map((key) => key.length));
  for (const key of result.generated) {
    const entry = result.lock.entries[key];
    const checks = entry?.checks;
    const duration = checks ? `${checks.durationSeconds.toFixed(1)} s` : '';
    const status = !checks ? 'not checked' : checks.issues.length === 0 ? 'ok' : 'needs attention';
    log(`  ${key.padEnd(width)}  ${duration.padStart(6)}  ${status}`);
    for (const issue of checks?.issues ?? []) log(`      - ${issue}`);
  }
  log(`Lock file: ${lockPath}`);
  if (result.flagged.length > 0) {
    log(
      `${String(result.flagged.length)} new line(s) failed an automatic check: listen to them first.`,
    );
  }
  if (result.generated.length > 0)
    log('Every new line needs a person to approve it before publishing.');
  return { lockPath, generated: result.generated, reused: result.reused, flagged: result.flagged };
}
