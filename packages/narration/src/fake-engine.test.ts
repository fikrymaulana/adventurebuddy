import { hasMediaSignature } from '@adventure-buddy/adventure-engine';
import { describe, expect, it } from 'vitest';
import { createFakeEngine, mp3Passthrough } from './fake-engine.ts';
import { describeEngineContract } from './testing.ts';

describeEngineContract('fake', { create: createFakeEngine, settings: {} });

describe('fake engine', () => {
  const engine = createFakeEngine();
  const say = (text: string, seed = 0) =>
    engine.synthesize({ text, locale: 'en', voice: {}, seed });

  it('returns a playable mp3', async () => {
    const { audio, format } = await say('Hello there');
    expect(format).toBe('mp3');
    expect(hasMediaSignature('mp3', audio)).toBe(true);
  });

  it('is deterministic, and differs by text and seed', async () => {
    const first = await say('Hello there');
    expect((await say('Hello there')).audio).toEqual(first.audio);
    expect((await say('Hello there', 1)).audio).not.toEqual(first.audio);
    expect((await say('Hello you')).audio).not.toEqual(first.audio);
  });

  it('makes longer audio for longer text', async () => {
    const short = await say('Hi');
    const long = await say('Can you find something soft in this room and touch it gently?');
    expect(long.audio.length).toBeGreaterThan(short.audio.length);
  });
});

describe('mp3 passthrough', () => {
  it('rejects anything that is not mp3', async () => {
    await expect(
      mp3Passthrough.toMp3({ audio: new Uint8Array([0x52, 0x49, 0x46, 0x46]), format: 'wav' }),
    ).rejects.toThrow(/expected mp3/);
  });
});
