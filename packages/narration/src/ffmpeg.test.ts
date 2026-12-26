import { hasMediaSignature } from '@adventure-buddy/adventure-engine';
import { describe, expect, it } from 'vitest';
import { analyseSamples } from './checks.ts';
import { createFakeEngine } from './fake-engine.ts';
import {
  ANALYSIS_SAMPLE_RATE,
  createFfmpegInspector,
  createFfmpegPostProcessor,
  decodeToSamples,
} from './ffmpeg.ts';
import { ffmpegAvailable } from './test-helpers.ts';

const ffmpegPath = process.env.NARRATION_FFMPEG ?? 'ffmpeg';
const engine = createFakeEngine();
const text = 'Can you find something red in this room?';
const say = async (format: 'wav' | 'mp3', seed = 0) =>
  engine.synthesize({ text, locale: 'en', voice: { format }, seed });

describe.skipIf(!ffmpegAvailable())('ffmpeg post-processing', () => {
  const post = createFfmpegPostProcessor({ ffmpegPath });

  it('turns WAV into mp3 with trimmed ends, a short lead-in and the target level', async () => {
    const wav = await say('wav');
    const mp3 = await post.toMp3(wav);
    expect(hasMediaSignature('mp3', mp3)).toBe(true);
    const analysis = analyseSamples(
      await decodeToSamples(mp3, { ffmpegPath }),
      ANALYSIS_SAMPLE_RATE,
    );
    // 8 words at 0.4 s plus 0.5 s of tone, then 0.15 s lead-in and 0.3 s tail.
    expect(analysis.speechSeconds).toBeCloseTo(3.7, 0);
    expect(analysis.durationSeconds).toBeGreaterThan(analysis.speechSeconds + 0.3);
    expect(analysis.activeLevelDbfs).toBeGreaterThan(-20);
    expect(analysis.activeLevelDbfs).toBeLessThan(-12);
    expect(analysis.clippedSamples).toBe(0);
  });

  it('gives the same bytes for the same input', async () => {
    const wav = await say('wav');
    expect(await post.toMp3(wav)).toEqual(await post.toMp3(wav));
  });

  it('versions itself by its arguments', () => {
    expect(post.version).toMatch(/^ffmpeg-1:[0-9a-f]{12}$/);
  });

  it('fails clearly on input that is not audio', async () => {
    await expect(
      post.toMp3({ audio: new TextEncoder().encode('not audio'), format: 'wav' }),
    ).rejects.toThrow(/ffmpeg exited with/);
  });
});

describe.skipIf(!ffmpegAvailable())('ffmpeg inspector', () => {
  const inspector = createFfmpegInspector({ ffmpegPath });

  it('passes a processed recording', async () => {
    const mp3 = await createFfmpegPostProcessor({ ffmpegPath }).toMp3(await say('wav'));
    const checks = await inspector.inspect(mp3, text);
    expect(checks.issues).toEqual([]);
    expect(checks.durationSeconds).toBeGreaterThan(3);
  });

  it('flags a silent recording', async () => {
    const checks = await inspector.inspect((await say('mp3')).audio, text);
    expect(checks.issues).toEqual(['no speech: the recording is silent']);
  });
});
