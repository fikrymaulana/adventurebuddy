/**
 * The speech engine port (ADR 0010 §2). The pipeline knows engines only through this interface,
 * so replacing one tool with another means writing one adapter and changing configuration.
 */

export type AudioFormat = 'wav' | 'mp3';

export interface EngineInfo {
  /** Stable adapter id, the same one narration config uses, e.g. `audiocpp-cli`. */
  id: string;
  /** Version of the engine itself, not of the adapter. Part of every line's input hash. */
  version: string;
  formats: readonly AudioFormat[];
}

/** Voice settings after the adapter has validated them. Opaque to the pipeline. */
export type VoiceSettings = Readonly<Record<string, unknown>>;

export interface SynthesisRequest {
  text: string;
  /** BCP 47, e.g. `en`. */
  locale: string;
  voice: VoiceSettings;
  /** For repeatable output where the engine supports it. A rejected line is retried with a new seed. */
  seed: number;
}

export interface SynthesisResult {
  audio: Uint8Array;
  format: AudioFormat;
  sampleRate?: number;
}

export interface SpeechEngine {
  describe(): Promise<EngineInfo>;
  /**
   * Validates voice settings from narration config with the adapter's own strict schema.
   * Throws on anything unknown or out of range.
   */
  parseSettings(raw: unknown): VoiceSettings;
  synthesize(request: SynthesisRequest, signal?: AbortSignal): Promise<SynthesisResult>;
}

/** Converts an engine's output into the pack's only audio type, mp3 (ADR 0007 §4). */
export interface PostProcessor {
  /** Part of every line's input hash, so a change regenerates affected lines. */
  readonly version: string;
  toMp3(result: SynthesisResult, signal?: AbortSignal): Promise<Uint8Array>;
}

export interface RecordingChecks {
  durationSeconds: number;
  /** Empty when the recording passed every automatic check. */
  issues: string[];
}

/** Runs the automatic checks on a finished mp3 (ADR 0010 §4). */
export interface RecordingInspector {
  inspect(mp3: Uint8Array, text: string, signal?: AbortSignal): Promise<RecordingChecks>;
}
