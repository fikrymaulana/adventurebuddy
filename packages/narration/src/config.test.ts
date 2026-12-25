import { describe, expect, it } from 'vitest';
import { narrationConfigSchema, resolveVoice } from './config.ts';
import { fakeConfig } from './test-helpers.ts';

describe('narration config', () => {
  it('maps characters to their profile, and everything else to the default', () => {
    const config = fakeConfig();
    expect(resolveVoice(config, 'guide', 'en').profile).toBe('dragon');
    expect(resolveVoice(config, 'someone-else', 'en').profile).toBe('narrator');
    expect(resolveVoice(config, undefined, 'en')).toMatchObject({
      profile: 'narrator',
      engine: 'fake',
      licence: 'test-only',
    });
  });

  it('rejects references to profiles that do not exist', () => {
    const result = narrationConfigSchema.safeParse({
      schemaVersion: 1,
      defaultProfile: 'missing',
      profiles: { narrator: { en: { engine: 'fake' } } },
      characters: { guide: 'also-missing' },
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([
      'defaultProfile',
      'characters.guide',
    ]);
  });

  it('rejects unknown fields', () => {
    expect(
      narrationConfigSchema.safeParse({
        schemaVersion: 1,
        defaultProfile: 'narrator',
        profiles: { narrator: { en: { engine: 'fake', script: 'x' } } },
      }).success,
    ).toBe(false);
  });

  it('fails clearly when a profile has no voice for the locale', () => {
    const config = fakeConfig({ profiles: { narrator: {}, dragon: {} } });
    expect(() => resolveVoice(config, undefined, 'en')).toThrow(/no "en" voice/);
  });
});
