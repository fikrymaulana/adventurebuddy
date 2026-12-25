import { describe, expect, it } from 'vitest';
import type { SpeechEngine } from './engine.ts';

/**
 * The contract every speech engine adapter must pass (ADR 0010 §2). Real engines run it in a
 * manual smoke test; CI runs it against the fake engine.
 */
export function describeEngineContract(
  name: string,
  options: { create: () => SpeechEngine; settings: Record<string, unknown> },
) {
  describe(`${name}: speech engine contract`, () => {
    const request = (engine: SpeechEngine) => ({
      text: 'Can you find something red?',
      locale: 'en',
      voice: engine.parseSettings(options.settings),
      seed: 0,
    });

    it('describes itself with an id, a version and at least one format', async () => {
      const info = await options.create().describe();
      expect(info.id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(info.version).not.toBe('');
      expect(info.formats.length).toBeGreaterThan(0);
    });

    it('rejects settings it does not know', () => {
      const engine = options.create();
      expect(() => engine.parseSettings({ ...options.settings, notASetting: true })).toThrow();
    });

    it('returns audio in a format it declares', async () => {
      const engine = options.create();
      const { formats } = await engine.describe();
      const result = await engine.synthesize(request(engine));
      expect(result.audio.length).toBeGreaterThan(0);
      expect(formats).toContain(result.format);
    });

    it('stops when the signal is already aborted', async () => {
      const engine = options.create();
      const controller = new AbortController();
      controller.abort(new Error('stopped'));
      await expect(engine.synthesize(request(engine), controller.signal)).rejects.toThrow();
    });
  });
}
