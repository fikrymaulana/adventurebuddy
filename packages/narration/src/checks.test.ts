import { describe, expect, it } from 'vitest';
import { analyseSamples, checkRecording } from './checks.ts';
import { toneSamples } from './test-helpers.ts';

const RATE = 16_000;
/** About -19 dBFS RMS, the level speech has after loudness normalisation. */
const SPEECH = 0.16;
const sixWords = 'Can you find something red here?';

const check = (segments: [number, number][], text = sixWords) =>
  checkRecording(analyseSamples(toneSamples(RATE, segments), RATE), text);

describe('analyseSamples', () => {
  it('measures sound between the first and the last noise, and the longest gap', () => {
    const analysis = analyseSamples(
      toneSamples(RATE, [
        [0.5, 0],
        [1, SPEECH],
        [0.6, 0],
        [1, SPEECH],
        [0.5, 0],
      ]),
      RATE,
    );
    expect(analysis.durationSeconds).toBeCloseTo(3.6, 2);
    expect(analysis.speechSeconds).toBeCloseTo(2.6, 1);
    expect(analysis.longestPauseSeconds).toBeCloseTo(0.6, 1);
    expect(analysis.activeLevelDbfs).toBeCloseTo(-18.9, 0);
    expect(analysis.clippedSamples).toBe(0);
  });
});

describe('checkRecording', () => {
  it('passes a line of believable length and level', () => {
    expect(check([[2.5, SPEECH]])).toEqual([]);
  });

  it('flags silence', () => {
    expect(check([[2, 0]])).toEqual(['no speech: the recording is silent']);
  });

  it('flags a line too short for its words, which suggests missing words', () => {
    expect(check([[0.6, SPEECH]])).toEqual([expect.stringMatching(/^too short/)]);
  });

  it('flags a line far too long for its words, which suggests repetition', () => {
    expect(check([[9, SPEECH]])).toEqual([expect.stringMatching(/^too long/)]);
  });

  it('flags a long pause in the middle', () => {
    const issues = check([
      [1, SPEECH],
      [1.5, 0],
      [1, SPEECH],
    ]);
    expect(issues).toEqual([expect.stringMatching(/^long pause: 1\.5 s/)]);
  });

  it('flags levels outside the target range', () => {
    expect(check([[2.5, 0.01]])).toEqual([expect.stringMatching(/^level -43\.0 dBFS/)]);
  });

  it('flags clipping', () => {
    expect(check([[2.5, 1.2]])).toEqual(
      expect.arrayContaining([expect.stringMatching(/^clipping/)]),
    );
  });
});
