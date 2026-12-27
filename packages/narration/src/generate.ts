import type { Pack } from '@adventure-buddy/adventure-engine';
import { hasMediaSignature } from '@adventure-buddy/adventure-engine';
import { sha256Hex } from './canonical.ts';
import { resolveVoice, type NarrationConfig } from './config.ts';
import type { EngineInfo, PostProcessor, RecordingInspector, SpeechEngine } from './engine.ts';
import { extractLines, type NarrationLocale } from './extract.ts';
import { applyLexicon } from './lexicon.ts';
import { emptyLock, lineInputHash, type LockEntry, type NarrationLock } from './lock.ts';
import { applyNarration, type Recording } from './pack-writer.ts';
import {
  emptyTrust,
  ensureTrack,
  recordPastApproval,
  isTrusted,
  recordChecks,
  trackId,
  TRUST_THRESHOLDS,
  type TrustRegistry,
} from './trust.ts';

/** The pack format's per-file cap (ADR 0006). */
const MAX_MEDIA_BYTES = 5 * 1024 * 1024;

export interface GenerateOptions {
  pack: Pack;
  locale: NarrationLocale;
  config: NarrationConfig;
  /** Adapters by the id narration config uses. */
  engines: Readonly<Record<string, SpeechEngine>>;
  postProcessor: PostProcessor;
  /** Automatic checks for each new recording. Without one, no checks are recorded. */
  inspector?: RecordingInspector;
  lock?: NarrationLock;
  /** Whether a recording is already stored beside the pack, so its line can be reused. */
  hasMedia: (sha256: string) => Promise<boolean>;
  /** Voice tracks and their modes (ADR 0010 §4). Without it every line needs a person. */
  trust?: TrustRegistry;
  /** Draws spot checks; default `Math.random`. */
  random?: () => number;
  signal?: AbortSignal;
  now?: () => Date;
}

export interface GenerateResult {
  pack: Pack;
  lock: NarrationLock;
  /** New recordings to store, by sha256. */
  media: Map<string, Uint8Array>;
  generated: string[];
  reused: string[];
  /** Newly generated lines that failed an automatic check. */
  flagged: string[];
  /** New lines a trusted track approved on its own, and those drawn for a spot check. */
  autoApproved: string[];
  spotChecks: string[];
  /** Reused lines whose approval the track did not hold yet, now counted for it. */
  pastApprovals: string[];
  /** The registry with every track used, check results, and any demotion. */
  trust: TrustRegistry;
}

/**
 * Narrates every line of a pack (ADR 0010 §3). Unchanged lines are reused; a changed text,
 * voice, engine version or post-processor makes a new recording that needs review again. Writes
 * nothing: the caller stores the result, so a failed run changes no files.
 */
export async function generateNarration(options: GenerateOptions): Promise<GenerateResult> {
  const { pack, locale, config, postProcessor, signal } = options;
  const now = options.now ?? (() => new Date());
  const previous = options.lock ?? emptyLock(pack.contentKey);
  if (previous.contentKey !== pack.contentKey) {
    throw new Error(`the lock file is for "${previous.contentKey}", not "${pack.contentKey}"`);
  }

  const infos = new Map<string, EngineInfo>();
  const describe = async (id: string, engine: SpeechEngine) => {
    let info = infos.get(id);
    if (!info) {
      info = await engine.describe();
      if (info.id !== id) throw new Error(`engine "${id}" describes itself as "${info.id}"`);
      infos.set(id, info);
    }
    return info;
  };

  const entries: Record<string, LockEntry> = {};
  const recordings = new Map<string, Recording>();
  const media = new Map<string, Uint8Array>();
  const generated: string[] = [];
  const reused: string[] = [];
  const flagged: string[] = [];
  const autoApproved: string[] = [];
  const spotChecks: string[] = [];
  const pastApprovals: string[] = [];
  const random = options.random ?? Math.random;
  let trust = options.trust ?? emptyTrust();

  for (const line of extractLines(pack, locale)) {
    signal?.throwIfAborted();
    const where = `node "${line.nodeKey}"`;
    const voice = resolveVoice(config, line.character, locale);
    const engine = options.engines[voice.engine];
    if (!engine) throw new Error(`${where}: no engine "${voice.engine}" is available`);
    const info = await describe(voice.engine, engine);
    const settings = engine.parseSettings(voice.settings);
    const spoken = applyLexicon(line.text, config.lexicon[locale], voice.lexicon);

    const prior = previous.entries[line.nodeKey];
    // A rejected line gets another take; otherwise keep the seed, so output stays repeatable.
    const seed = prior ? prior.seed + (prior.review.state === 'rejected' ? 1 : 0) : 0;
    const engineRef = { id: info.id, version: info.version };
    const trackInput = {
      profile: voice.profile,
      locale,
      engine: engineRef,
      settings,
      postProcess: postProcessor.version,
    };
    const track = trackId(trackInput);
    trust = ensureTrack(trust, trackInput);
    const inputHash = lineInputHash({
      // What the engine hears: a lexicon change regenerates exactly the lines it touches.
      text: spoken,
      locale,
      engine: engineRef,
      settings,
      postProcess: postProcessor.version,
      seed,
    });

    if (
      prior?.inputHash === inputHash &&
      prior.review.state !== 'rejected' &&
      (media.has(prior.output.sha256) || (await options.hasMedia(prior.output.sha256)))
    ) {
      if (prior.review.state === 'approved' && prior.review.at !== undefined) {
        // A person's approval the track does not hold yet (made before trust mode existed):
        // count it once, at the time it was made.
        const before = trust;
        trust = recordPastApproval(
          trust,
          track,
          { contentKey: pack.contentKey, nodeKey: line.nodeKey, sha256: prior.output.sha256 },
          prior.review.at,
        );
        if (trust !== before) pastApprovals.push(line.nodeKey);
      }
      // The track follows the current profile name, which is not part of the input hash.
      entries[line.nodeKey] = { ...prior, profile: voice.profile, track };
      recordings.set(line.nodeKey, prior.output);
      reused.push(line.nodeKey);
      continue;
    }

    let audio: Uint8Array;
    try {
      const result = await engine.synthesize(
        { text: spoken, locale, voice: settings, seed },
        signal,
      );
      audio = await postProcessor.toMp3(result, signal);
    } catch (error) {
      throw new Error(`${where}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
    if (audio.length === 0 || audio.length > MAX_MEDIA_BYTES || !hasMediaSignature('mp3', audio)) {
      throw new Error(`${where}: the recording is not a usable mp3 of at most 5 MB`);
    }

    const checks = options.inspector
      ? await options.inspector.inspect(audio, spoken, signal)
      : undefined;
    const passed = checks?.issues.length === 0;
    if (checks && !passed) flagged.push(line.nodeKey);
    // Read before recording these checks: the line that demotes a track is not approved by it.
    const trusted = isTrusted(trust, track);
    if (checks) trust = recordChecks(trust, track, passed, now());
    const auto = trusted && passed && isTrusted(trust, track);
    const spotCheck = auto && random() < TRUST_THRESHOLDS.spotCheckRate;
    if (auto) autoApproved.push(line.nodeKey);
    if (spotCheck) spotChecks.push(line.nodeKey);
    const output = { sha256: sha256Hex(audio), bytes: audio.length };
    media.set(output.sha256, audio);
    recordings.set(line.nodeKey, output);
    entries[line.nodeKey] = {
      inputHash,
      text: line.text,
      ...(spoken === line.text ? {} : { spoken }),
      locale,
      profile: voice.profile,
      track,
      engine: engineRef,
      postProcess: postProcessor.version,
      seed,
      ...(voice.licence === undefined ? {} : { licence: voice.licence }),
      output,
      ...(checks ? { checks } : {}),
      review: {
        state: auto ? 'auto-approved' : 'generated',
        at: now().toISOString(),
        ...(spotCheck ? { spotCheck: 'pending' as const } : {}),
      },
    };
    generated.push(line.nodeKey);
  }

  return {
    pack: applyNarration(pack, recordings),
    lock: { schemaVersion: 1, contentKey: pack.contentKey, entries },
    media,
    generated,
    reused,
    flagged,
    autoApproved,
    spotChecks,
    pastApprovals,
    trust,
  };
}
