import type { SpeechEngine } from './engine.ts';
import { createFakeEngine } from './fake-engine.ts';

/**
 * Every adapter the CLI can use, by the id narration config names. Adding an engine means adding
 * one adapter file and one line here (ADR 0010 §2). Adapters read their own binary paths, model
 * roots and keys from the environment, never from packs.
 */
export function createEngines(): Record<string, SpeechEngine> {
  return { fake: createFakeEngine() };
}
