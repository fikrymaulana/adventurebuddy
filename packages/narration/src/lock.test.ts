import { describe, expect, it } from 'vitest';
import { emptyLock, lineInputHash, parseLock, serialiseLock } from './lock.ts';

const input = {
  text: 'Hello',
  locale: 'en',
  engine: { id: 'fake', version: '1' },
  settings: { a: 1, b: 2 },
  postProcess: 'passthrough-1',
  seed: 0,
};

describe('narration lock', () => {
  it('hashes inputs independently of key order', () => {
    expect(lineInputHash({ ...input, settings: { b: 2, a: 1 } })).toBe(lineInputHash(input));
  });

  it('changes the hash when anything that shapes the audio changes', () => {
    const base = lineInputHash(input);
    expect(lineInputHash({ ...input, text: 'Hello!' })).not.toBe(base);
    expect(lineInputHash({ ...input, engine: { id: 'fake', version: '2' } })).not.toBe(base);
    expect(lineInputHash({ ...input, postProcess: 'ffmpeg-1' })).not.toBe(base);
    expect(lineInputHash({ ...input, seed: 1 })).not.toBe(base);
  });

  it('round-trips through its stable file form', () => {
    const lock = emptyLock('colour-hunt');
    const text = serialiseLock(lock);
    expect(text.endsWith('\n')).toBe(true);
    expect(parseLock(JSON.parse(text))).toEqual(lock);
  });

  it('rejects unknown review states', () => {
    expect(() =>
      parseLock({
        schemaVersion: 1,
        contentKey: 'colour-hunt',
        entries: {
          welcome: {
            inputHash: 'a'.repeat(64),
            text: 'Hi',
            locale: 'en',
            profile: 'narrator',
            engine: { id: 'fake', version: '1' },
            postProcess: 'passthrough-1',
            seed: 0,
            output: { sha256: 'b'.repeat(64), bytes: 10 },
            review: { state: 'published' },
          },
        },
      }),
    ).toThrow();
  });
});
