import type { SpeechEngine } from './engine.ts';
import { createElevenLabsEngine } from './elevenlabs-engine.ts';
import { createFakeEngine } from './fake-engine.ts';

/**
 * Every adapter the CLI can use, by the id narration config names. Adding an engine means adding
 * one adapter file and one line here (ADR 0010 §2). Adapters read their own binary paths, model
 * roots and keys from the environment, never from packs.
 */
export function createEngines(env: NodeJS.ProcessEnv = process.env): Record<string, SpeechEngine> {
  return {
    fake: createFakeEngine(),
    elevenlabs: createElevenLabsEngine({
      apiKey: env.ELEVENLABS_API_KEY,
      ...(env.ELEVENLABS_BASE_URL ? { baseUrl: env.ELEVENLABS_BASE_URL } : {}),
    }),
  };
}
