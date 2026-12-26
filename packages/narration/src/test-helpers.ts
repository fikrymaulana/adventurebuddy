import { validatePack, type Pack } from '@adventure-buddy/adventure-engine';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { narrationConfigSchema, type NarrationConfig } from './config.ts';

export const demoPackDirectory = new URL(
  '../../../examples/demo-content/colour-hunt/',
  import.meta.url,
);

/** A fresh, validated copy of the public demo pack. */
export function demoPack(): Pack {
  const result = validatePack(
    JSON.parse(readFileSync(new URL('pack.json', demoPackDirectory), 'utf8')),
  );
  if (!result.ok) throw new Error(result.issues.join('\n'));
  return result.pack;
}

export function fakeConfig(overrides: Partial<NarrationConfig> = {}): NarrationConfig {
  return narrationConfigSchema.parse({
    schemaVersion: 1,
    defaultProfile: 'narrator',
    profiles: {
      narrator: { en: { engine: 'fake', licence: 'test-only' } },
      dragon: { en: { engine: 'fake', settings: { secondsPerWord: 0.5 } } },
    },
    characters: { guide: 'dragon' },
    ...overrides,
  });
}

/**
 * Whether ffmpeg can run. Tests that need it are skipped without it, except where
 * NARRATION_REQUIRE_FFMPEG=1 (CI), which turns a missing ffmpeg into a failure.
 */
export function ffmpegAvailable(): boolean {
  const found = spawnSync(process.env.NARRATION_FFMPEG ?? 'ffmpeg', ['-version']).status === 0;
  if (!found && process.env.NARRATION_REQUIRE_FFMPEG === '1') {
    throw new Error('NARRATION_REQUIRE_FFMPEG=1 but ffmpeg was not found');
  }
  return found;
}

/** Mono float samples: `[seconds, amplitude]` segments of a 300 Hz tone, 0 meaning silence. */
export function toneSamples(sampleRate: number, segments: readonly [number, number][]) {
  const total = segments.reduce((sum, [seconds]) => sum + Math.round(seconds * sampleRate), 0);
  const samples = new Float32Array(total);
  let offset = 0;
  for (const [seconds, amplitude] of segments) {
    const count = Math.round(seconds * sampleRate);
    for (let index = 0; index < count; index += 1) {
      samples[offset + index] = amplitude * Math.sin((2 * Math.PI * 300 * index) / sampleRate);
    }
    offset += count;
  }
  return samples;
}
