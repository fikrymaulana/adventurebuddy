import { hasMediaSignature } from '@adventure-buddy/adventure-engine';
import { z } from 'zod';
import type { SpeechEngine } from './engine.ts';

/**
 * Settings for one ElevenLabs voice (ADR 0010 §2). Every voice setting is filled in here and
 * sent with each request, so a change made in the ElevenLabs dashboard cannot alter recordings
 * behind the lock file's back.
 */
const settingsSchema = z
  .object({
    voiceId: z.string().regex(/^[A-Za-z0-9]{8,64}$/),
    /** For example `eleven_multilingual_v2` or `eleven_v4`. Part of every line's hash. */
    model: z.string().regex(/^[a-z0-9_]{1,64}$/),
    /**
     * Bump this by hand after retraining or replacing the voice under the same id, so every
     * line is generated and reviewed again. The API gives voices no version of their own.
     */
    voiceRevision: z.string().min(1).max(40).default('1'),
    outputFormat: z.enum(['mp3_44100_128', 'mp3_44100_192']).default('mp3_44100_128'),
    stability: z.number().min(0).max(1).default(0.5),
    similarityBoost: z.number().min(0).max(1).default(0.75),
    style: z.number().min(0).max(1).default(0),
    useSpeakerBoost: z.boolean().default(true),
    /** The ElevenLabs app allows 0.7–1.2; the API reference states no range. */
    speed: z.number().min(0.7).max(1.2).default(1),
    /** ISO 639-1. Not supported by `eleven_multilingual_v2`, which ignores it. */
    languageCode: z
      .string()
      .regex(/^[a-z]{2,3}$/)
      .optional(),
    applyTextNormalization: z.enum(['auto', 'on', 'off']).default('auto'),
  })
  .strict();
export type ElevenLabsSettings = z.infer<typeof settingsSchema>;

export interface ElevenLabsOptions {
  /** Read from `ELEVENLABS_API_KEY` by the CLI. Checked only when a line is synthesised. */
  apiKey: string | undefined;
  /** Default `https://api.elevenlabs.io`; a regional host may be set instead. */
  baseUrl?: string;
  /** Per request. Default 60 s. */
  timeoutMs?: number;
  /** Attempts for rate limits, server errors and network failures. Default 4. */
  attempts?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const MAX_RESPONSE_BYTES = 10 * 1024 * 1024;
const MAX_TEXT_CHARACTERS = 5000;
const ALLOWED_HOSTS = /^api(?:\.[a-z]{2,4})?(?:\.residency)?\.elevenlabs\.io$/;

class ElevenLabsError extends Error {
  readonly retryAfterMs: number | undefined;
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean, retryAfterMs?: number) {
    super(message);
    this.retryable = retryable;
    this.retryAfterMs = retryAfterMs;
  }
}

const defaultSleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason as Error);
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason as Error);
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });

/** `Retry-After` in seconds or as a date; capped so one answer cannot stall a run. */
function retryAfter(header: string | null): number | undefined {
  if (header === null) return undefined;
  const seconds = Number(header);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(header) - Date.now();
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), 60_000) : undefined;
}

/** A short reason from an error body, never the request or its headers. */
async function reason(response: Response): Promise<string> {
  let text: string;
  try {
    text = (await response.text()).slice(0, 2000);
  } catch {
    return '';
  }
  try {
    const body = JSON.parse(text) as { detail?: unknown };
    const detail = body.detail;
    if (typeof detail === 'string') return detail.slice(0, 300);
    if (Array.isArray(detail)) {
      return detail
        .map((item) => (item as { msg?: unknown }).msg)
        .filter((message): message is string => typeof message === 'string')
        .join('; ')
        .slice(0, 300);
    }
    if (detail && typeof detail === 'object') {
      const message = (detail as { message?: unknown }).message;
      if (typeof message === 'string') return message.slice(0, 300);
    }
  } catch {
    // Not JSON: say nothing rather than echo an unknown body.
  }
  return '';
}

async function readLimited(response: Response): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    throw new ElevenLabsError('the recording is larger than 10 MB', false);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_RESPONSE_BYTES) {
    throw new ElevenLabsError('the recording is larger than 10 MB', false);
  }
  return bytes;
}

/**
 * The hosted ElevenLabs voice (ADR 0010 §2), used for the version 1 voice the owner cloned. Sends
 * step text, never child data, to ElevenLabs. The key comes from the environment and appears in
 * no message, log or lock file.
 */
export function createElevenLabsEngine(options: ElevenLabsOptions): SpeechEngine {
  const base = new URL(options.baseUrl ?? 'https://api.elevenlabs.io');
  if (base.protocol !== 'https:' || !ALLOWED_HOSTS.test(base.hostname)) {
    throw new Error('ELEVENLABS_BASE_URL must be an https://api…elevenlabs.io address');
  }
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const attempts = options.attempts ?? 4;
  const timeoutMs = options.timeoutMs ?? 60_000;

  async function attempt(
    settings: ElevenLabsSettings,
    text: string,
    seed: number,
    signal?: AbortSignal,
  ) {
    const url = new URL(`/v1/text-to-speech/${encodeURIComponent(settings.voiceId)}`, base);
    url.searchParams.set('output_format', settings.outputFormat);
    const timeout = AbortSignal.timeout(timeoutMs);
    let response: Response;
    try {
      response = await doFetch(url, {
        method: 'POST',
        headers: {
          'xi-api-key': options.apiKey ?? '',
          'content-type': 'application/json',
          accept: 'audio/mpeg',
        },
        body: JSON.stringify({
          text,
          model_id: settings.model,
          ...(settings.languageCode === undefined ? {} : { language_code: settings.languageCode }),
          voice_settings: {
            stability: settings.stability,
            similarity_boost: settings.similarityBoost,
            style: settings.style,
            use_speaker_boost: settings.useSpeakerBoost,
            speed: settings.speed,
          },
          seed,
          apply_text_normalization: settings.applyTextNormalization,
        }),
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'error',
      });
    } catch {
      if (signal?.aborted) throw signal.reason as Error;
      const what = timeout.aborted
        ? `no answer within ${String(timeoutMs / 1000)} s`
        : 'network error';
      throw new ElevenLabsError(`ElevenLabs: ${what}`, true);
    }

    if (!response.ok) {
      const detail = await reason(response);
      const suffix = detail ? `: ${detail}` : '';
      const status = response.status;
      if (status === 401 || status === 403) {
        throw new ElevenLabsError(
          `ElevenLabs refused the API key (${String(status)})${suffix}`,
          false,
        );
      }
      const retryable = status === 429 || status >= 500;
      throw new ElevenLabsError(
        `ElevenLabs answered ${String(status)}${suffix}`,
        retryable,
        retryAfter(response.headers.get('retry-after')),
      );
    }
    const audio = await readLimited(response);
    if (!hasMediaSignature('mp3', audio)) {
      throw new ElevenLabsError('ElevenLabs did not return mp3 audio', false);
    }
    return audio;
  }

  return {
    describe: () => Promise.resolve({ id: 'elevenlabs', version: 'api-v1', formats: ['mp3'] }),
    parseSettings: (raw) => settingsSchema.parse(raw),
    synthesize: async (request, signal) => {
      signal?.throwIfAborted();
      if (!options.apiKey) throw new Error('ELEVENLABS_API_KEY is not set');
      if (request.text.length > MAX_TEXT_CHARACTERS) {
        throw new Error(`the line is longer than ${String(MAX_TEXT_CHARACTERS)} characters`);
      }
      const settings = settingsSchema.parse(request.voice);
      for (let tried = 1; ; tried += 1) {
        try {
          const audio = await attempt(settings, request.text, request.seed, signal);
          return { audio, format: 'mp3' as const, sampleRate: 44_100 };
        } catch (error) {
          if (!(error instanceof ElevenLabsError) || !error.retryable || tried >= attempts) {
            throw error;
          }
          await sleep(error.retryAfterMs ?? 1000 * 2 ** (tried - 1), signal);
        }
      }
    },
  };
}
