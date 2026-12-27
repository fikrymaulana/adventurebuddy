/**
 * Narration authoring tools (ADR 0010). Used only by operator scripts in the content pipeline:
 * the API, the adventure engine and the web app must never import this package.
 */
export * from './config.ts';
export * from './engine.ts';
export * from './extract.ts';
export {
  AUDIOCPP_FAMILIES,
  createAudioCppEngine,
  type AudioCppOptions,
} from './audiocpp-engine.ts';
export { createElevenLabsEngine, type ElevenLabsOptions } from './elevenlabs-engine.ts';
export { createFakeEngine, mp3Passthrough } from './fake-engine.ts';
export * from './lexicon.ts';
export * from './generate.ts';
export * from './lock.ts';
export * from './pack-writer.ts';
export * from './review.ts';
export {
  createAudioCppHttpEngine,
  type AudioCppHttpOptions,
  type AudioCppHttpSettings,
} from './audiocpp-http-engine.ts';
export * from './trust.ts';
