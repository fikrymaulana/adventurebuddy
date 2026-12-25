import { validatePack, type Pack } from '@adventure-buddy/adventure-engine';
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
