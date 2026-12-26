import { createHash } from 'node:crypto';
import { createReadStream, readFileSync, realpathSync, statSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { z } from 'zod';
import { sha256Hex } from './canonical.ts';
import type { SpeechEngine } from './engine.ts';
import { runProcess } from './process.ts';

/**
 * Families checked against audio.cpp's licence table (ADR 0010 §6). Models with non-commercial
 * licences (omnivoice, f5_tts) or an unclear one (piper) are left out on purpose.
 */
export const AUDIOCPP_FAMILIES = {
  kokoro_tts: 'Apache-2.0',
  pocket_tts: 'CC-BY-4.0 (attribution required)',
  supertonic: 'BigScience OpenRAIL-M (use restrictions apply)',
  voxcpm2: 'Apache-2.0',
} as const;
type Family = keyof typeof AUDIOCPP_FAMILIES;

/** A path below a root, written relative to it: never absolute, never leaving it. */
const relativePath = z
  .string()
  .min(1)
  .max(300)
  .refine((path) => !isAbsolute(path) && !path.split(/[\\/]/).includes('..'), {
    error: 'must be a path relative to its root, without ".."',
  });

const settingsObject = z
  .object({
    family: z.enum(Object.keys(AUDIOCPP_FAMILIES) as [Family, ...Family[]]),
    /** A model file or folder under `AUDIOCPP_MODELS_ROOT`. */
    model: relativePath,
    /** Bump after replacing model files at the same path; every line is then made again. */
    modelRevision: z.string().min(1).max(40).default('1'),
    /** A built-in voice, for example kokoro's `af_heart` or supertonic's `F1`. */
    voiceId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,40}$/)
      .optional(),
    /** A WAV clip under `AUDIOCPP_VOICES_ROOT`, for cloning. Kept private, never in this repo. */
    voiceRef: relativePath.optional(),
    /** The clip's transcript, for families that use one (voxcpm2). */
    referenceText: z.string().min(1).max(1000).optional(),
    language: z
      .string()
      .regex(/^[a-z]{2,3}(?:-[a-z]{2})?$/)
      .optional(),
  })
  .strict();

const rawSettingsSchema = settingsObject
  .refine((settings) => !(settings.voiceId && settings.voiceRef), {
    error: 'use voiceId or voiceRef, not both',
  })
  .refine((settings) => settings.referenceText === undefined || settings.voiceRef !== undefined, {
    error: 'referenceText needs a voiceRef',
  });

/** Parsed settings also carry the clip's hash, so a new clip at the same path is noticed. */
const settingsSchema = settingsObject
  .extend({
    voiceRefSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
  })
  .strict();
type Settings = z.infer<typeof settingsSchema>;

export interface AudioCppOptions {
  /** `AUDIOCPP_CLI`: the `audiocpp_cli` binary. Checked only when a line is made. */
  binary: string | undefined;
  /** `AUDIOCPP_MODELS_ROOT`. */
  modelsRoot: string | undefined;
  /** `AUDIOCPP_VOICES_ROOT`, for reference clips. */
  voicesRoot?: string | undefined;
  /** `AUDIOCPP_BACKEND`: cpu, metal, cuda or vulkan. Default: metal on Apple silicon, else cpu. */
  backend?: string | undefined;
  /** `AUDIOCPP_THREADS`. Default 4. */
  threads?: number;
  /** Per line. Default 5 minutes: the first line also loads the model. */
  timeoutMs?: number;
}

const BACKENDS = ['cpu', 'metal', 'cuda', 'vulkan'] as const;
const MAX_WAV_BYTES = 50 * 1024 * 1024;

/** Resolves `path` under `root`, refusing anything that ends up outside it, links included. */
function inside(root: string | undefined, path: string, what: string): string {
  if (!root) throw new Error(`${what} needs its root folder to be set`);
  const base = realpathSync(resolve(root));
  let full: string;
  try {
    full = realpathSync(resolve(base, path));
  } catch (error) {
    throw new Error(`${what} "${path}" was not found under ${base}`, { cause: error });
  }
  const offset = relative(base, full);
  if (offset === '' || offset.startsWith(`..${sep}`) || offset === '..' || isAbsolute(offset)) {
    throw new Error(`${what} "${path}" is outside ${base}`);
  }
  return full;
}

async function fileSha256(path: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

const isWav = (bytes: Uint8Array) =>
  bytes.length > 44 &&
  Buffer.from(bytes.subarray(0, 4)).toString('latin1') === 'RIFF' &&
  Buffer.from(bytes.subarray(8, 12)).toString('latin1') === 'WAVE';

/**
 * Runs audio.cpp's `audiocpp_cli` locally (ADR 0010 §2): an argument array, never a shell, in a
 * temporary folder removed afterwards. Text never leaves the machine. The engine version is a
 * hash of the binary plus the backend, so upgrading audio.cpp or switching backend makes every
 * line again, under a new voice track.
 */
export function createAudioCppEngine(options: AudioCppOptions): SpeechEngine {
  const backend =
    options.backend ??
    (process.platform === 'darwin' && process.arch === 'arm64' ? 'metal' : 'cpu');
  if (!(BACKENDS as readonly string[]).includes(backend)) {
    throw new Error(`AUDIOCPP_BACKEND must be one of ${BACKENDS.join(', ')}`);
  }
  const threads = options.threads ?? 4;
  if (!Number.isInteger(threads) || threads < 1 || threads > 256) {
    throw new Error('AUDIOCPP_THREADS must be a whole number from 1 to 256');
  }
  const timeoutMs = options.timeoutMs ?? 5 * 60_000;
  let version: Promise<string> | undefined;

  const binary = () => {
    if (!options.binary) throw new Error('AUDIOCPP_CLI is not set');
    if (!isAbsolute(options.binary)) throw new Error('AUDIOCPP_CLI must be an absolute path');
    return options.binary;
  };

  return {
    describe: async () => {
      version ??= (async () => {
        const path = binary();
        if (!statSync(path, { throwIfNoEntry: false })?.isFile()) {
          throw new Error(`audiocpp_cli was not found at "${path}"`);
        }
        return `bin-${(await fileSha256(path)).slice(0, 16)}-${backend}`;
      })();
      return { id: 'audiocpp-cli', version: await version, formats: ['wav'] };
    },

    parseSettings: (raw) => {
      const settings: Settings = rawSettingsSchema.parse(raw);
      if (settings.voiceRef === undefined) return settings;
      const clip = inside(options.voicesRoot, settings.voiceRef, 'voiceRef');
      return { ...settings, voiceRefSha256: sha256Hex(readFileSync(clip)) };
    },

    synthesize: async (request, signal) => {
      signal?.throwIfAborted();
      const settings = settingsSchema.parse(request.voice);
      // A leading dash could be read as an option by the program's argument parser.
      if (/^\s*-/.test(request.text)) throw new Error('a line may not start with "-"');
      const path = binary();
      const model = inside(options.modelsRoot, settings.model, 'model');
      const clip =
        settings.voiceRef === undefined
          ? undefined
          : inside(options.voicesRoot, settings.voiceRef, 'voiceRef');
      if (clip && settings.voiceRefSha256 !== sha256Hex(await readFile(clip))) {
        throw new Error('the voiceRef clip changed during the run; run again');
      }

      const folder = await mkdtemp(join(tmpdir(), 'audiocpp-'));
      try {
        const out = join(folder, 'line.wav');
        const args = [
          '--task',
          'tts',
          '--family',
          settings.family,
          '--model',
          model,
          '--backend',
          backend,
          '--threads',
          String(threads),
          '--seed',
          String(request.seed),
          '--out-format',
          'pcm16',
          '--text',
          request.text,
          '--out',
          out,
          ...(settings.voiceId ? ['--voice-id', settings.voiceId] : []),
          ...(clip ? ['--voice-ref', clip] : []),
          ...(settings.referenceText ? ['--reference-text', settings.referenceText] : []),
          ...(settings.language ? ['--language', settings.language] : []),
        ];
        await runProcess(path, args, {
          timeoutMs,
          maxOutputBytes: 1024 * 1024,
          ...(signal ? { signal } : {}),
        });
        let audio: Buffer;
        try {
          audio = await readFile(out);
        } catch (error) {
          throw new Error('audiocpp_cli finished without writing a recording', { cause: error });
        }
        if (audio.length > MAX_WAV_BYTES || !isWav(audio)) {
          throw new Error('audiocpp_cli did not write a usable WAV file');
        }
        return { audio: new Uint8Array(audio), format: 'wav' as const };
      } finally {
        await rm(folder, { recursive: true, force: true });
      }
    },
  };
}
