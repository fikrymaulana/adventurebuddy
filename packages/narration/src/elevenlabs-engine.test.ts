import { describe, expect, it } from 'vitest';
import { createElevenLabsEngine, type ElevenLabsOptions } from './elevenlabs-engine.ts';
import { createFakeEngine } from './fake-engine.ts';
import { describeEngineContract } from './testing.ts';

const key = 'sk_test_not_a_real_key_0123456789';
const settings = { voiceId: 'Abc123Def456Ghi789', model: 'eleven_multilingual_v2' };

const mp3 = async () =>
  (await createFakeEngine().synthesize({ text: 'hello', locale: 'en', voice: {}, seed: 0 })).audio;

interface Call {
  url: URL;
  init: RequestInit;
}

/** A stand-in for fetch: answers from a queue and records every request. */
function fakeFetch(answers: (() => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const fetchImpl = ((url: URL, init: RequestInit) => {
    calls.push({ url, init });
    const answer = answers.shift();
    if (!answer) throw new Error('unexpected request');
    return Promise.resolve(answer());
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

const audioResponse = async () =>
  new Response(await mp3(), { status: 200, headers: { 'content-type': 'audio/mpeg' } });

function engine(
  answers: (() => Response | Promise<Response>)[],
  options: Partial<ElevenLabsOptions> = {},
) {
  const { calls, fetchImpl } = fakeFetch(answers);
  const sleeps: number[] = [];
  const created = createElevenLabsEngine({
    apiKey: key,
    fetch: fetchImpl,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    ...options,
  });
  return { engine: created, calls, sleeps };
}

const request = (voice: Record<string, unknown> = settings, seed = 3) => ({
  text: 'Can you find something red?',
  locale: 'en',
  voice: createElevenLabsEngine({ apiKey: key }).parseSettings(voice),
  seed,
});

describeEngineContract('elevenlabs', {
  create: () => {
    const { fetchImpl } = fakeFetch(Array.from({ length: 10 }, () => audioResponse));
    return createElevenLabsEngine({ apiKey: key, fetch: fetchImpl });
  },
  settings,
});

describe('elevenlabs engine', () => {
  it('sends the documented request with every voice setting filled in', async () => {
    const { engine: tts, calls } = engine([audioResponse]);
    const result = await tts.synthesize(request());
    expect(result.format).toBe('mp3');

    const [call] = calls;
    expect(call?.url.toString()).toBe(
      'https://api.elevenlabs.io/v1/text-to-speech/Abc123Def456Ghi789?output_format=mp3_44100_128',
    );
    expect(call?.init.method).toBe('POST');
    expect(call?.init.redirect).toBe('error');
    expect((call?.init.headers as Record<string, string>)['xi-api-key']).toBe(key);
    expect(JSON.parse(call?.init.body as string)).toEqual({
      text: 'Can you find something red?',
      model_id: 'eleven_multilingual_v2',
      voice_settings: {
        stability: 0.5,
        similarity_boost: 0.75,
        style: 0,
        use_speaker_boost: true,
        speed: 1,
      },
      seed: 3,
      apply_text_normalization: 'auto',
    });
  });

  it('puts the defaults into the parsed settings, so they are part of each line hash', () => {
    const parsed = createElevenLabsEngine({ apiKey: key }).parseSettings(settings);
    expect(parsed).toMatchObject({ voiceRevision: '1', stability: 0.5, speed: 1 });
  });

  it('refuses settings outside their range', () => {
    const tts = createElevenLabsEngine({ apiKey: key });
    expect(() => tts.parseSettings({ ...settings, speed: 2 })).toThrow();
    expect(() => tts.parseSettings({ ...settings, voiceId: '../../v1/user' })).toThrow();
    expect(() => tts.parseSettings({ voiceId: settings.voiceId })).toThrow();
  });

  it('retries rate limits and server errors, honouring Retry-After', async () => {
    const {
      engine: tts,
      calls,
      sleeps,
    } = engine([
      () => new Response('{}', { status: 429, headers: { 'retry-after': '2' } }),
      () => new Response('{}', { status: 503 }),
      audioResponse,
    ]);
    await tts.synthesize(request());
    expect(calls).toHaveLength(3);
    expect(sleeps).toEqual([2000, 2000]);
  });

  it('gives up after the last attempt with the reason ElevenLabs gave', async () => {
    const busy = () =>
      new Response(JSON.stringify({ detail: { message: 'too many requests' } }), { status: 429 });
    const { engine: tts, calls } = engine([busy, busy], { attempts: 2 });
    await expect(tts.synthesize(request())).rejects.toThrow(
      'ElevenLabs answered 429: too many requests',
    );
    expect(calls).toHaveLength(2);
  });

  it('does not retry a refused key or a validation error, and never repeats the key', async () => {
    const { engine: refused, calls } = engine([() => new Response('{}', { status: 401 })]);
    const message = await refused.synthesize(request()).then(
      () => 'no error',
      (caught: unknown) => (caught as Error).message,
    );
    expect(message).toBe('ElevenLabs refused the API key (401)');
    expect(message).not.toContain(key);
    expect(calls).toHaveLength(1);

    const invalid = () =>
      new Response(
        JSON.stringify({ detail: [{ loc: ['body', 'text'], msg: 'field required', type: 'x' }] }),
        {
          status: 422,
        },
      );
    const { engine: tts } = engine([invalid]);
    await expect(tts.synthesize(request())).rejects.toThrow(
      'ElevenLabs answered 422: field required',
    );
  });

  it('retries network failures and refuses audio that is not mp3', async () => {
    const { engine: tts, calls } = engine([
      () => Promise.reject(new TypeError('fetch failed')),
      () => new Response('not audio', { status: 200 }),
    ]);
    await expect(tts.synthesize(request())).rejects.toThrow('did not return mp3');
    expect(calls).toHaveLength(2);
  });

  it('fails before any request without a key', async () => {
    const { engine: tts, calls } = engine([], { apiKey: undefined });
    await expect(tts.synthesize(request())).rejects.toThrow('ELEVENLABS_API_KEY is not set');
    expect(calls).toHaveLength(0);
  });

  it('accepts only ElevenLabs API hosts over https', () => {
    expect(() =>
      createElevenLabsEngine({ apiKey: key, baseUrl: 'https://api.eu.residency.elevenlabs.io' }),
    ).not.toThrow();
    expect(() =>
      createElevenLabsEngine({ apiKey: key, baseUrl: 'https://api.us.elevenlabs.io' }),
    ).not.toThrow();
    expect(() =>
      createElevenLabsEngine({ apiKey: key, baseUrl: 'http://api.elevenlabs.io' }),
    ).toThrow();
    expect(() =>
      createElevenLabsEngine({ apiKey: key, baseUrl: 'https://evil.example' }),
    ).toThrow();
  });
});
