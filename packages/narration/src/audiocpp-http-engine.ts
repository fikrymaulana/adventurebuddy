import { z } from 'zod';
import type { SpeechEngine } from './engine.ts';

/**
 * Settings for one voice on an `audiocpp_server` (ADR 0010 §2). The model and any reference clip
 * live on the server, so the adapter cannot hash them: their revisions are stated here instead,
 * and bumping one makes every line again.
 */
const settingsObject = z
  .object({
    /** The server's model id (its `--model-id` or config `models[].id`), not a file name. */
    model: z.string().regex(/^[A-Za-z0-9_.-]{1,64}$/),
    /** Bump after changing the model behind the same id on the server. */
    modelRevision: z.string().min(1).max(40).default('1'),
    /** A built-in voice, for example pocket_tts's `alba` (see `GET /v1/audio/voices`). */
    voice: z
      .string()
      .regex(/^[A-Za-z0-9_-]{1,40}$/)
      .optional(),
    /**
     * A WAV clip in the server's voices folder, for cloning, written relative to it. Kept private
     * on the server, never in this repository.
     */
    voiceRef: z
      .string()
      .regex(/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\.wav$/, {
        error: 'must be a .wav path relative to the server voices folder',
      })
      .max(200)
      .optional(),
    /**
     * The clip's sha256 (`sha256sum` on the server), required with voiceRef. A new clip under
     * the same name then means new lines instead of a silent change of voice.
     */
    voiceRefSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .optional(),
    /** The clip's transcript, for families that use one (voxcpm2). */
    referenceText: z.string().min(1).max(1000).optional(),
  })
  .strict();

const settingsSchema = settingsObject
  .refine((settings) => (settings.voice === undefined) !== (settings.voiceRef === undefined), {
    error: 'set exactly one of voice or voiceRef',
  })
  .refine(
    (settings) => (settings.voiceRef === undefined) === (settings.voiceRefSha256 === undefined),
    {
      error: 'voiceRef and voiceRefSha256 go together',
    },
  )
  .refine((settings) => settings.referenceText === undefined || settings.voiceRef !== undefined, {
    error: 'referenceText needs a voiceRef',
  });
export type AudioCppHttpSettings = z.infer<typeof settingsObject>;

export interface AudioCppHttpOptions {
  /**
   * `AUDIOCPP_SERVER_URL`, e.g. `http://127.0.0.1:8089` through an SSH tunnel. Plain http is
   * accepted only on loopback, because the server has no authentication of its own.
   */
  baseUrl: string | undefined;
  /** Where the server's container sees its voices folder. Default `/voices`. */
  voicesMount?: string;
  /** Per request. Default 5 minutes: the first line may also load the model. */
  timeoutMs?: number;
  /** Attempts for a busy server and network failures. Default 3. */
  attempts?: number;
  fetch?: typeof fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

const MAX_RESPONSE_BYTES = 50 * 1024 * 1024;
const MAX_TEXT_CHARACTERS = 2000;
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

class ServerError extends Error {
  readonly retryable: boolean;
  constructor(message: string, retryable: boolean) {
    super(message);
    this.retryable = retryable;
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

/** The server's `{"error":{"message":…}}`, shortened; nothing else from an unknown body. */
async function reason(response: Response): Promise<string> {
  try {
    const body = JSON.parse((await response.text()).slice(0, 4000)) as {
      error?: { message?: unknown };
    };
    const message = body.error?.message;
    return typeof message === 'string' ? message.slice(0, 300) : '';
  } catch {
    return '';
  }
}

async function readLimited(response: Response): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    throw new ServerError('the recording is larger than 50 MB', false);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length > MAX_RESPONSE_BYTES) {
    throw new ServerError('the recording is larger than 50 MB', false);
  }
  return bytes;
}

/** The sample rate of a RIFF/WAVE file, or undefined when it is not one. */
function wavSampleRate(bytes: Uint8Array): number | undefined {
  if (bytes.length <= 44) return undefined;
  const ascii = (start: number) => Buffer.from(bytes.subarray(start, start + 4)).toString('latin1');
  if (ascii(0) !== 'RIFF' || ascii(8) !== 'WAVE') return undefined;
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(24, true);
}

const healthSchema = z.object({
  status: z.literal('ok'),
  backend: z.string().regex(/^[a-z0-9_-]{1,20}$/),
  version: z.string().regex(/^[A-Za-z0-9._+-]{1,40}$/),
  git: z
    .string()
    .regex(/^[A-Za-z0-9._-]{1,40}$/)
    .optional(),
});

/**
 * Calls an `audiocpp_server` (ADR 0010 §2), which keeps the model loaded between lines. Sends
 * step text, never child data, to a server the owner runs. The engine version comes from the
 * server's `/health` (release, commit and backend), so upgrading the server makes every line
 * again under a new voice track.
 */
export function createAudioCppHttpEngine(options: AudioCppHttpOptions): SpeechEngine {
  const doFetch = options.fetch ?? fetch;
  const sleep = options.sleep ?? defaultSleep;
  const attempts = options.attempts ?? 3;
  const timeoutMs = options.timeoutMs ?? 5 * 60_000;
  const voicesMount = (options.voicesMount ?? '/voices').replace(/\/+$/, '');
  if (!voicesMount.startsWith('/')) throw new Error('the voices mount must be an absolute path');
  let base: URL | undefined;
  let version: Promise<string> | undefined;

  const server = () => {
    if (base) return base;
    if (!options.baseUrl) throw new Error('AUDIOCPP_SERVER_URL is not set');
    const url = new URL(options.baseUrl);
    const plainOk = url.protocol === 'http:' && LOOPBACK.has(url.hostname);
    if (!(plainOk || url.protocol === 'https:') || url.username || url.password) {
      throw new Error(
        'AUDIOCPP_SERVER_URL must be http on 127.0.0.1 or localhost (an SSH tunnel), or https',
      );
    }
    if (url.pathname !== '/' || url.search || url.hash) {
      throw new Error('AUDIOCPP_SERVER_URL must be just a scheme, host and port');
    }
    base = url;
    return url;
  };

  async function call(path: string, init: RequestInit, signal?: AbortSignal) {
    const url = new URL(path, server());
    const timeout = AbortSignal.timeout(timeoutMs);
    try {
      return await doFetch(url, {
        ...init,
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        redirect: 'error',
      });
    } catch {
      if (signal?.aborted) throw signal.reason as Error;
      const what = timeout.aborted
        ? `no answer within ${String(timeoutMs / 1000)} s`
        : `cannot reach ${url.host} (is the SSH tunnel open?)`;
      throw new ServerError(`audio.cpp server: ${what}`, true);
    }
  }

  async function readVersion() {
    const response = await call('/health', { headers: { accept: 'application/json' } });
    if (!response.ok) {
      throw new Error(`audio.cpp server /health answered ${String(response.status)}`);
    }
    const health = healthSchema.parse(await response.json());
    const git = health.git && health.git !== 'unknown' ? `-${health.git}` : '';
    return `server-${health.version}${git}-${health.backend}`;
  }

  async function attempt(
    settings: AudioCppHttpSettings,
    text: string,
    seed: number,
    signal?: AbortSignal,
  ) {
    const response = await call(
      '/v1/audio/speech',
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'audio/wav' },
        body: JSON.stringify({
          model: settings.model,
          input: text,
          ...(settings.voice === undefined ? {} : { voice: settings.voice }),
          ...(settings.voiceRef === undefined
            ? {}
            : { voice_ref: `${voicesMount}/${settings.voiceRef}` }),
          ...(settings.referenceText === undefined
            ? {}
            : { reference_text: settings.referenceText }),
          seed,
          response_format: 'wav',
        }),
      },
      signal,
    );
    if (!response.ok) {
      const detail = await reason(response);
      const suffix = detail ? `: ${detail}` : '';
      const status = response.status;
      throw new ServerError(
        `audio.cpp server answered ${String(status)}${suffix}`,
        status === 503 || status === 502 || status === 504,
      );
    }
    const audio = await readLimited(response);
    const sampleRate = wavSampleRate(audio);
    if (sampleRate === undefined) {
      throw new ServerError('audio.cpp server did not return WAV audio', false);
    }
    return { audio, sampleRate };
  }

  return {
    describe: async () => {
      version ??= readVersion().catch((error: unknown) => {
        version = undefined;
        throw error;
      });
      return { id: 'audiocpp-http', version: await version, formats: ['wav'] };
    },
    parseSettings: (raw) => settingsSchema.parse(raw),
    synthesize: async (request, signal) => {
      signal?.throwIfAborted();
      if (request.text.trim() === '') throw new Error('the line is empty');
      if (request.text.length > MAX_TEXT_CHARACTERS) {
        throw new Error(`the line is longer than ${String(MAX_TEXT_CHARACTERS)} characters`);
      }
      const settings = settingsSchema.parse(request.voice);
      for (let tried = 1; ; tried += 1) {
        try {
          const { audio, sampleRate } = await attempt(settings, request.text, request.seed, signal);
          return { audio, format: 'wav' as const, sampleRate };
        } catch (error) {
          if (!(error instanceof ServerError) || !error.retryable || tried >= attempts) throw error;
          await sleep(2000 * 2 ** (tried - 1), signal);
        }
      }
    },
  };
}
