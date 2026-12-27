import { readPackDirectory } from '@adventure-buddy/content-provider';
import { join } from 'node:path';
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
import { serialiseTrust } from '../trust.ts';
import {
  defaultConfigPath,
  defaultLockPath,
  defaultTrustPath,
  exists,
  readJson,
  readTrustFile,
} from './files.ts';

export interface GenerateCommand {
  packDirectory: string;
  /** Default: `narration.config.json` beside the pack directory. */
  configPath?: string;
  /** Default: `<contentKey>.narration.lock.json` beside the pack directory, never inside it. */
  lockPath?: string;
  /** Default: `narration.trust.json` beside the pack directory. */
  trustPath?: string;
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
  autoApproved: string[];
  spotChecks: string[];
  pastApprovals: string[];
}

/** `narration:generate`: narrates one pack and writes its media, pack.json and lock file. */
export async function runGenerate(command: GenerateCommand): Promise<GenerateSummary> {
  const { packDirectory, log } = command;
  const { pack } = await readPackDirectory(packDirectory);
  const configPath = command.configPath ?? defaultConfigPath(packDirectory);
  const lockPath = command.lockPath ?? defaultLockPath(packDirectory, pack.contentKey);
  const trustPath = command.trustPath ?? defaultTrustPath(packDirectory);
  const trust = await readTrustFile(trustPath);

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
    trust,
    hasMedia: (sha256) => exists(join(packDirectory, narrationMediaPath(sha256))),
    ...(command.signal ? { signal: command.signal } : {}),
  });

  await writeNarratedPack(packDirectory, result.pack, result.media, {
    ...(command.format ? { format: command.format } : {}),
  });
  // Written after the pack: if this fails, the next run regenerates instead of trusting stale data.
  await writeFileAtomic(lockPath, serialiseLock(result.lock));
  await writeFileAtomic(trustPath, serialiseTrust(result.trust));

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
    let status = !checks ? 'not checked' : checks.issues.length === 0 ? 'ok' : 'needs attention';
    if (entry?.review.state === 'auto-approved') {
      status += entry.review.spotCheck ? ', auto-approved, spot check' : ', auto-approved';
    }
    log(`  ${key.padEnd(width)}  ${duration.padStart(6)}  ${status}`);
    for (const issue of checks?.issues ?? []) log(`      - ${issue}`);
  }
  log(`Lock file: ${lockPath}`);
  if (result.flagged.length > 0) {
    log(
      `${String(result.flagged.length)} new line(s) failed an automatic check: listen to them first.`,
    );
  }
  if (result.pastApprovals.length > 0) {
    log(
      `${String(result.pastApprovals.length)} earlier approval(s) counted for the voice track ` +
        'record (made before trust mode).',
    );
  }
  const needPerson = result.generated.length - result.autoApproved.length;
  if (result.autoApproved.length > 0) {
    log(
      `${String(result.autoApproved.length)} line(s) auto-approved by a trusted voice track; ` +
        `${String(result.spotChecks.length)} drawn for a spot check.`,
    );
  }
  if (needPerson > 0) {
    log(`${String(needPerson)} new line(s) need a person to approve them before publishing.`);
  }
  for (const [id, track] of Object.entries(result.trust.tracks)) {
    const before = trust.tracks[id];
    if (before?.mode === 'trusted' && track.mode === 'supervised') {
      log(`Voice track ${id} is supervised again: ${track.changes.at(-1)?.reason ?? ''}`);
    }
  }
  return {
    lockPath,
    generated: result.generated,
    reused: result.reused,
    flagged: result.flagged,
    autoApproved: result.autoApproved,
    spotChecks: result.spotChecks,
    pastApprovals: result.pastApprovals,
  };
}
