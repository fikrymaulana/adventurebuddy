/**
 * Automatic checks on every recording (ADR 0010 §4). They catch obvious faults, such as a cut-off
 * line, a long gap, clipping or the wrong level, so people can spend their listening on how the
 * line sounds. They do not judge pronunciation; that needs the optional ASR round trip.
 */

export interface AudioAnalysis {
  durationSeconds: number;
  /** From the first sound to the last. */
  speechSeconds: number;
  /** Longest quiet stretch between the first sound and the last. */
  longestPauseSeconds: number;
  /** RMS level of the windows with sound, in dBFS; -Infinity when there is none. */
  activeLevelDbfs: number;
  /** Samples at or beyond full scale. */
  clippedSamples: number;
}

const WINDOW_SECONDS = 0.02;
const SILENCE_DBFS = -45;
const FULL_SCALE = 0.999;

const toDbfs = (meanSquare: number) =>
  meanSquare > 0 ? 10 * Math.log10(meanSquare) : Number.NEGATIVE_INFINITY;

export function analyseSamples(samples: Float32Array, sampleRate: number): AudioAnalysis {
  const windowSize = Math.max(1, Math.round(sampleRate * WINDOW_SECONDS));
  const windows: { meanSquare: number; active: boolean }[] = [];
  let clippedSamples = 0;
  for (let start = 0; start < samples.length; start += windowSize) {
    const end = Math.min(start + windowSize, samples.length);
    let sum = 0;
    for (let index = start; index < end; index += 1) {
      const value = samples[index] ?? 0;
      sum += value * value;
      if (Math.abs(value) >= FULL_SCALE) clippedSamples += 1;
    }
    const meanSquare = sum / (end - start);
    windows.push({ meanSquare, active: toDbfs(meanSquare) > SILENCE_DBFS });
  }

  const first = windows.findIndex((window) => window.active);
  const last = windows.findLastIndex((window) => window.active);
  let longestPause = 0;
  let pause = 0;
  let activeSum = 0;
  let activeCount = 0;
  for (let index = Math.max(first, 0); first >= 0 && index <= last; index += 1) {
    const window = windows[index];
    if (window?.active) {
      activeSum += window.meanSquare;
      activeCount += 1;
      pause = 0;
    } else {
      pause += 1;
      longestPause = Math.max(longestPause, pause);
    }
  }

  return {
    durationSeconds: samples.length / sampleRate,
    speechSeconds: first < 0 ? 0 : ((last - first + 1) * windowSize) / sampleRate,
    longestPauseSeconds: (longestPause * windowSize) / sampleRate,
    activeLevelDbfs: activeCount === 0 ? Number.NEGATIVE_INFINITY : toDbfs(activeSum / activeCount),
    clippedSamples,
  };
}

export interface CheckLimits {
  /** Fastest believable pace for a children's narrator. */
  maxWordsPerSecond: number;
  /** Slowest; lines may also run one second longer for pauses and expression. */
  minWordsPerSecond: number;
  maxPauseSeconds: number;
  /** Sound level after loudness normalisation; -16 LUFS speech is about -19 dBFS RMS. */
  levelDbfs: { min: number; max: number };
  maxClippedSamples: number;
}

export const DEFAULT_LIMITS: CheckLimits = {
  maxWordsPerSecond: 4,
  minWordsPerSecond: 1,
  maxPauseSeconds: 1.2,
  levelDbfs: { min: -26, max: -12 },
  maxClippedSamples: 0,
};

export const countWords = (text: string) => text.split(/\s+/).filter(Boolean).length;

/** Problems a person should hear before the line is used; empty when there are none. */
export function checkRecording(
  analysis: AudioAnalysis,
  text: string,
  limits: CheckLimits = DEFAULT_LIMITS,
): string[] {
  if (analysis.speechSeconds === 0) return ['no speech: the recording is silent'];
  const issues: string[] = [];
  const words = countWords(text);
  const seconds = analysis.speechSeconds;
  const shortest = words / limits.maxWordsPerSecond;
  const longest = words / limits.minWordsPerSecond + 1;
  const shown = (value: number) => value.toFixed(1);
  if (seconds < shortest) {
    issues.push(
      `too short: ${shown(seconds)} s for ${String(words)} words (at least ${shown(shortest)} s); words may be missing`,
    );
  }
  if (seconds > longest) {
    issues.push(
      `too long: ${shown(seconds)} s for ${String(words)} words (at most ${shown(longest)} s); words may be repeated`,
    );
  }
  if (analysis.longestPauseSeconds > limits.maxPauseSeconds) {
    issues.push(`long pause: ${shown(analysis.longestPauseSeconds)} s of silence mid-line`);
  }
  const level = analysis.activeLevelDbfs;
  if (level < limits.levelDbfs.min || level > limits.levelDbfs.max) {
    issues.push(
      `level ${shown(level)} dBFS is outside ${String(limits.levelDbfs.min)} to ${String(limits.levelDbfs.max)} dBFS`,
    );
  }
  if (analysis.clippedSamples > limits.maxClippedSamples) {
    issues.push(`clipping: ${String(analysis.clippedSamples)} samples at full scale`);
  }
  return issues;
}
