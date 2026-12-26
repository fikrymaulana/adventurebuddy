import { describe, expect, it } from 'vitest';
import { createAudioCppHttpEngine, type AudioCppHttpOptions } from './audiocpp-http-engine.ts';
import { createFakeEngine } from './fake-engine.ts';
import { describeEngineContract } from './testing.ts';

const baseUrl = 'http://127.0.0.1:8089';
const builtIn = { model: 'pocket-en', voice: 'alba' };
const clipSha = 'a'.repeat(64);
const cloned = { model: 'pocket-en', voiceRef: 'v1/guide.wav', voiceRefSha256: clipSha };

const wav = async () =>
  (
    await createFakeEngine().synthesize({
      text: 'hello',
      locale: 'en',
      voice: { format: 'wav' },
      seed: 0,
    })
  ).audio;

interface Call {
  url: URL;
  init: RequestInit;
}

const health =
  (body: Record<string, unknown> = {}) =>
  () =>
    Response.json({ status: 'ok', backend: 'cpu', version: '0.9.9', git: 'unknown', ...body });
const audio = async () =>
  new Response(await wav(), { status: 200, headers: { 'content-type': 'audio/wav' } });
const failure = (status: number, message: string) => () =>
  Response.json({ error: { message, type: 'server_error' } }, { status });

/** Answers from a queue and records every request. */
function fakeFetch(answers: (() => Response | Promise<Response>)[]) {
  const calls: Call[] = [];
  const fetchImpl = ((url: URL, init: RequestInit) => {
    calls.push({ url, init });
    const answer = answers.shift();
    if (!answer) throw new TypeError('fetch failed');
    return Promise.resolve(answer());
  }) as unknown as typeof fetch;
  return { calls, fetchImpl };
}

function engine(
  answers: (() => Response | Promise<Response>)[],
  options: Partial<AudioCppHttpOptions> = {},
) {
  const { calls, fetchImpl } = fakeFetch(answers);
  const sleeps: number[] = [];
  const created = createAudioCppHttpEngine({
    baseUrl,
    fetch: fetchImpl,
    sleep: (ms) => {
      sleeps.push(ms);
      return Promise.resolve();
    },
    ...options,
  });
  return { engine: created, calls, sleeps };
}

const request = (voice: Record<string, unknown> = builtIn, seed = 3) => ({
  text: 'Can you find something red?',
  locale: 'en',
  voice: createAudioCppHttpEngine({ baseUrl }).parseSettings(voice),
  seed,
});

const body = (call: Call | undefined) =>
  JSON.parse(call?.init.body as string) as Record<string, unknown>;

describeEngineContract('audiocpp-http', {
  create: () => engine([health(), ...Array.from({ length: 10 }, () => audio)]).engine,
  settings: builtIn,
});

describe('audiocpp-http engine', () => {
  it('sends the model, voice and seed and returns the WAV with its sample rate', async () => {
    const { engine: created, calls } = engine([audio]);
    const result = await created.synthesize(request());
    expect(result.format).toBe('wav');
    expect(result.sampleRate).toBeGreaterThan(0);
    expect(calls[0]?.url.href).toBe(`${baseUrl}/v1/audio/speech`);
    expect(calls[0]?.init.method).toBe('POST');
    expect(calls[0]?.init.redirect).toBe('error');
    expect(body(calls[0])).toEqual({
      model: 'pocket-en',
      input: 'Can you find something red?',
      voice: 'alba',
      seed: 3,
      response_format: 'wav',
    });
  });

  it('points a reference clip at the server voices folder', async () => {
    const { engine: created, calls } = engine([audio], { voicesMount: '/srv/voices/' });
    await created.synthesize(request({ ...cloned, referenceText: 'Hello, explorer.' }));
    expect(body(calls[0])).toMatchObject({
      voice_ref: '/srv/voices/v1/guide.wav',
      reference_text: 'Hello, explorer.',
    });
    expect(body(calls[0])).not.toHaveProperty('voice');
  });

  it('versions itself from the server release, commit and backend', async () => {
    expect((await engine([health()]).engine.describe()).version).toBe('server-0.9.9-cpu');
    expect(
      (await engine([health({ git: 'abc1234', backend: 'cuda' })]).engine.describe()).version,
    ).toBe('server-0.9.9-abc1234-cuda');
  });

  it('asks /health once, but again after a failure', async () => {
    const { engine: created, calls } = engine([failure(500, 'down'), health()]);
    await expect(created.describe()).rejects.toThrow('/health answered 500');
    await created.describe();
    await created.describe();
    expect(calls).toHaveLength(2);
  });

  it('retries a busy server, then gives up with its message', async () => {
    const busy = failure(503, 'server_busy');
    const { engine: retried, sleeps } = engine([busy, audio]);
    await retried.synthesize(request());
    expect(sleeps).toEqual([2000]);

    const { engine: stuck, calls } = engine([busy, busy, busy]);
    await expect(stuck.synthesize(request())).rejects.toThrow('answered 503: server_busy');
    expect(calls).toHaveLength(3);
  });

  it('does not retry a request the server refused', async () => {
    const { engine: created, calls } = engine([failure(400, 'unknown model id: nope')]);
    await expect(created.synthesize(request())).rejects.toThrow(
      'answered 400: unknown model id: nope',
    );
    expect(calls).toHaveLength(1);
  });

  it('says to check the tunnel when the server cannot be reached', async () => {
    const { engine: created, calls } = engine([]);
    await expect(created.synthesize(request())).rejects.toThrow('is the SSH tunnel open?');
    expect(calls).toHaveLength(3);
  });

  it('refuses audio that is not WAV', async () => {
    const { engine: created } = engine([() => new Response('not audio', { status: 200 })]);
    await expect(created.synthesize(request())).rejects.toThrow('did not return WAV');
  });

  it('accepts plain http only on loopback', async () => {
    for (const url of [
      'http://192.168.3.9:8080',
      'ftp://127.0.0.1',
      'http://u:p@127.0.0.1:8089',
      'http://127.0.0.1:8089/x',
    ]) {
      await expect(engine([audio], { baseUrl: url }).engine.synthesize(request())).rejects.toThrow(
        'AUDIOCPP_SERVER_URL',
      );
    }
    for (const url of ['http://localhost:8089', 'https://tts.example.test']) {
      await expect(
        engine([audio], { baseUrl: url }).engine.synthesize(request()),
      ).resolves.toBeDefined();
    }
    await expect(
      engine([audio], { baseUrl: undefined }).engine.synthesize(request()),
    ).rejects.toThrow('AUDIOCPP_SERVER_URL is not set');
  });

  it('validates voice settings strictly', () => {
    const created = createAudioCppHttpEngine({ baseUrl });
    const parse = (raw: unknown) => created.parseSettings(raw);
    expect(parse(builtIn)).toMatchObject({ modelRevision: '1' });
    expect(() => parse({ model: 'pocket-en' })).toThrow('exactly one of voice or voiceRef');
    expect(() => parse({ ...builtIn, voiceRef: 'a.wav', voiceRefSha256: clipSha })).toThrow();
    expect(() => parse({ model: 'pocket-en', voiceRef: 'a.wav' })).toThrow('go together');
    expect(() => parse({ ...cloned, voiceRef: '../etc/passwd.wav' })).toThrow();
    expect(() => parse({ ...cloned, voiceRef: '/abs/clip.wav' })).toThrow();
    expect(() => parse({ ...builtIn, referenceText: 'hi' })).toThrow('needs a voiceRef');
    expect(() => parse({ ...builtIn, model: 'bad model' })).toThrow();
  });

  it('refuses empty and overlong lines before calling the server', async () => {
    const { engine: created, calls } = engine([audio]);
    await expect(created.synthesize({ ...request(), text: '  ' })).rejects.toThrow('empty');
    await expect(created.synthesize({ ...request(), text: 'a'.repeat(2001) })).rejects.toThrow(
      'longer',
    );
    expect(calls).toHaveLength(0);
  });
});
