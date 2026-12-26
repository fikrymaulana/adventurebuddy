import { randomInt } from 'node:crypto';
import { mkdir, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { NarrationConfig } from '../config.ts';
import type { PostProcessor, SpeechEngine } from '../engine.ts';
import type { NarrationLocale } from '../extract.ts';
import { applyLexicon } from '../lexicon.ts';
import { comparePage } from './compare-page.ts';

export interface CompareCommand {
  config: NarrationConfig;
  /** At least two voice profiles from the config. */
  profiles: readonly string[];
  lines: readonly string[];
  locale: NarrationLocale;
  /** A new or empty folder; nothing in it is overwritten. */
  outDirectory: string;
  engines: Readonly<Record<string, SpeechEngine>>;
  postProcessor: PostProcessor;
  log: (line: string) => void;
  signal?: AbortSignal;
  /** For tests. Default: crypto's uniform randomInt. */
  random?: (below: number) => number;
}

export interface CompareKey {
  locale: string;
  lines: { text: string; takes: Record<string, string> }[];
}

const MAX_LINES = 30;
const MAX_PROFILES = 6;

/**
 * `narration:compare` (ADR 0010 §5): renders the same lines through several voice profiles with
 * the same post-processing, so they sound equally loud, and writes them under letters shuffled
 * per line, plus a page to listen blind. Nothing is written into packs or lock files.
 */
export async function runCompare(command: CompareCommand): Promise<CompareKey> {
  const { config, profiles, lines, locale, outDirectory, log, signal } = command;
  const random = command.random ?? ((below: number) => randomInt(below));
  if (new Set(profiles).size !== profiles.length) throw new Error('a profile is listed twice');
  if (profiles.length < 2 || profiles.length > MAX_PROFILES) {
    throw new Error(`compare 2 to ${String(MAX_PROFILES)} profiles`);
  }
  if (lines.length === 0 || lines.length > MAX_LINES) {
    throw new Error(`compare 1 to ${String(MAX_LINES)} lines`);
  }

  // Check everything before the first, possibly slow or paid, request.
  const voices = profiles.map((profile) => {
    const voice = config.profiles[profile]?.[locale];
    if (!voice) throw new Error(`profile "${profile}" has no "${locale}" voice`);
    const engine = command.engines[voice.engine];
    if (!engine) throw new Error(`profile "${profile}": no engine "${voice.engine}" is available`);
    return { profile, voice, engine, settings: engine.parseSettings(voice.settings) };
  });

  await mkdir(outDirectory, { recursive: true });
  if ((await readdir(outDirectory)).length > 0) {
    throw new Error(`${outDirectory} is not empty`);
  }

  const key: CompareKey = { locale, lines: [] };
  for (const [index, text] of lines.entries()) {
    const order = [...voices];
    for (let i = order.length - 1; i > 0; i -= 1) {
      const j = random(i + 1);
      const a = order[i];
      const b = order[j];
      if (a && b) {
        order[i] = b;
        order[j] = a;
      }
    }
    const takes: Record<string, string> = {};
    for (const [position, { profile, voice, engine, settings }] of order.entries()) {
      signal?.throwIfAborted();
      const letter = String.fromCharCode(65 + position);
      const spoken = applyLexicon(text, config.lexicon[locale], voice.lexicon);
      const started = Date.now();
      let mp3: Uint8Array;
      try {
        const result = await engine.synthesize(
          { text: spoken, locale, voice: settings, seed: 0 },
          signal,
        );
        mp3 = await command.postProcessor.toMp3(result, signal);
      } catch (error) {
        throw new Error(
          `line ${String(index + 1)}, profile "${profile}": ${error instanceof Error ? error.message : String(error)}`,
          { cause: error },
        );
      }
      const name = `line-${String(index + 1).padStart(2, '0')}-${letter}.mp3`;
      await writeFile(join(outDirectory, name), mp3, { flag: 'wx' });
      takes[letter] = profile;
      log(`  line ${String(index + 1)} ${letter}  ${((Date.now() - started) / 1000).toFixed(1)} s`);
    }
    key.lines.push({ text, takes });
  }

  await writeFile(join(outDirectory, 'key.json'), `${JSON.stringify(key, null, 2)}\n`, {
    flag: 'wx',
  });
  await writeFile(join(outDirectory, 'index.html'), comparePage(key), { flag: 'wx' });
  log(`Open ${join(outDirectory, 'index.html')} and pick the best take for each line.`);
  log('key.json says which profile made each letter: do not open it before listening.');
  return key;
}
