import { createAudioCppEngine } from './audiocpp-engine.ts';
import { createAudioCppHttpEngine } from './audiocpp-http-engine.ts';
import type { SpeechEngine } from './engine.ts';
import { createElevenLabsEngine } from './elevenlabs-engine.ts';
import { createFakeEngine } from './fake-engine.ts';

/**
 * Every adapter the CLI can use, by the id narration config names. Adding an engine means adding
 * one adapter file and one line here (ADR 0010 §2). Adapters read their own binary paths, model
 * roots and keys from the environment, never from packs.
 */
export function createEngines(env: NodeJS.ProcessEnv = process.env): Record<string, SpeechEngine> {
  const threads = env.AUDIOCPP_THREADS === undefined ? undefined : Number(env.AUDIOCPP_THREADS);
  return {
    fake: createFakeEngine(),
    'audiocpp-cli': createAudioCppEngine({
      binary: env.AUDIOCPP_CLI,
      modelsRoot: env.AUDIOCPP_MODELS_ROOT,
      voicesRoot: env.AUDIOCPP_VOICES_ROOT,
      backend: env.AUDIOCPP_BACKEND,
      ...(threads === undefined ? {} : { threads }),
    }),
    'audiocpp-http': createAudioCppHttpEngine({
      baseUrl: env.AUDIOCPP_SERVER_URL,
      ...(env.AUDIOCPP_SERVER_VOICES ? { voicesMount: env.AUDIOCPP_SERVER_VOICES } : {}),
    }),
    elevenlabs: createElevenLabsEngine({
      apiKey: env.ELEVENLABS_API_KEY,
      ...(env.ELEVENLABS_BASE_URL ? { baseUrl: env.ELEVENLABS_BASE_URL } : {}),
    }),
  };
}
