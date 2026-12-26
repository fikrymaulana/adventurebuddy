import { sha256Hex } from './canonical.ts';
import { analyseSamples, checkRecording, DEFAULT_LIMITS, type CheckLimits } from './checks.ts';
import type { PostProcessor, RecordingInspector } from './engine.ts';
import { runProcess } from './process.ts';

/** One loudness for every engine (ADR 0010 §3), in LUFS, with a true-peak ceiling in dBTP. */
export const LOUDNESS_TARGET = { integrated: -16, truePeak: -1.5 } as const;

const MAX_MP3_BYTES = 5 * 1024 * 1024;
const TRIM = 'silenceremove=start_periods=1:start_duration=0:start_threshold=-50dB';

/**
 * Trim silence at both ends, normalise loudness, add a short, even lead-in and tail, then
 * encode mono 44.1 kHz 128 kbit/s mp3 without tags. `bitexact` keeps the encoder's version out
 * of the file, so the same input gives the same bytes.
 */
export const POST_PROCESS_ARGS: readonly string[] = [
  '-af',
  [
    TRIM,
    'areverse',
    TRIM,
    'areverse',
    `loudnorm=I=${String(LOUDNESS_TARGET.integrated)}:TP=${String(LOUDNESS_TARGET.truePeak)}:LRA=11`,
    'adelay=150:all=1',
    'apad=pad_dur=0.3',
  ].join(','),
  '-ar',
  '44100',
  '-ac',
  '1',
  '-c:a',
  'libmp3lame',
  '-b:a',
  '128k',
  '-map_metadata',
  '-1',
  '-id3v2_version',
  '0',
  '-write_id3v1',
  '0',
  '-fflags',
  '+bitexact',
  '-flags:a',
  '+bitexact',
];

export interface FfmpegOptions {
  /** Path to the ffmpeg binary. Default: `ffmpeg` on the PATH. */
  ffmpegPath?: string;
  timeoutMs?: number;
}

const common = ['-hide_banner', '-loglevel', 'error', '-nostats'];

/** The post-processor for every real engine. Its version follows its arguments. */
export function createFfmpegPostProcessor(options: FfmpegOptions = {}): PostProcessor {
  const ffmpeg = options.ffmpegPath ?? 'ffmpeg';
  const timeoutMs = options.timeoutMs ?? 60_000;
  return {
    version: `ffmpeg-1:${sha256Hex(POST_PROCESS_ARGS.join('\0')).slice(0, 12)}`,
    toMp3: async (result, signal) => {
      const args = [
        ...common,
        '-f',
        result.format,
        '-i',
        'pipe:0',
        ...POST_PROCESS_ARGS,
        '-f',
        'mp3',
        'pipe:1',
      ];
      const output = await runProcess(ffmpeg, args, {
        input: result.audio,
        timeoutMs,
        maxOutputBytes: MAX_MP3_BYTES,
        ...(signal ? { signal } : {}),
      });
      if (output.length === 0) throw new Error('ffmpeg produced no audio: the input may be silent');
      return new Uint8Array(output);
    },
  };
}

/** Sample rate used for checks. Enough for duration, pauses, level and clipping. */
export const ANALYSIS_SAMPLE_RATE = 16_000;

/** Decodes audio to mono 32-bit float samples for the automatic checks. */
export async function decodeToSamples(
  audio: Uint8Array,
  options: FfmpegOptions & { signal?: AbortSignal } = {},
): Promise<Float32Array> {
  const output = await runProcess(
    options.ffmpegPath ?? 'ffmpeg',
    [
      ...common,
      '-i',
      'pipe:0',
      '-ac',
      '1',
      '-ar',
      String(ANALYSIS_SAMPLE_RATE),
      '-f',
      'f32le',
      'pipe:1',
    ],
    {
      input: audio,
      timeoutMs: options.timeoutMs ?? 60_000,
      // Five minutes of audio at most.
      maxOutputBytes: ANALYSIS_SAMPLE_RATE * 4 * 300,
      ...(options.signal ? { signal: options.signal } : {}),
    },
  );
  const samples = new Float32Array(Math.floor(output.length / 4));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = output.readFloatLE(index * 4);
  }
  return samples;
}

/** Decodes each recording and runs the automatic checks on it. */
export function createFfmpegInspector(
  options: FfmpegOptions & { limits?: CheckLimits } = {},
): RecordingInspector {
  return {
    inspect: async (mp3, text, signal) => {
      const samples = await decodeToSamples(mp3, { ...options, ...(signal ? { signal } : {}) });
      const analysis = analyseSamples(samples, ANALYSIS_SAMPLE_RATE);
      return {
        durationSeconds: Math.round(analysis.durationSeconds * 100) / 100,
        issues: checkRecording(analysis, text, options.limits ?? DEFAULT_LIMITS),
      };
    },
  };
}
