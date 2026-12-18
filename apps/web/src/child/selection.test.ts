import type { AdventureSummary, ChildProfileResponse } from '@adventure-buddy/contracts';
import { describe, expect, it } from 'vitest';
import { chooseAdventure, resolveChild } from './selection.ts';

const child = (id: string, ageBand: '4-5' | '6-8' = '4-5'): ChildProfileResponse => ({
  id,
  nickname: id,
  ageBand,
  preferences: {},
  createdAt: '2026-12-17T10:00:00.000Z',
  updatedAt: '2026-12-17T10:00:00.000Z',
});
const adventure = (id: string, ageBands: AdventureSummary['ageBands']): AdventureSummary => ({
  id,
  title: id,
  summary: id,
  ageBands,
  estimatedMinutes: 10,
  activityCategories: [],
  supervisionLevel: 'adult_nearby',
  setting: 'indoor',
});

describe('who is playing', () => {
  it('uses the only profile, whatever was remembered', () => {
    expect(resolveChild([child('a')], 'gone')).toMatchObject({
      status: 'ready',
      child: { id: 'a' },
    });
  });
  it('uses the remembered profile when there are several', () => {
    expect(resolveChild([child('a'), child('b')], 'b')).toMatchObject({ child: { id: 'b' } });
  });
  it('never guesses between several profiles', () => {
    const several = [child('a'), child('b', '6-8')];
    for (const remembered of [undefined, 'deleted']) {
      expect(resolveChild(several, remembered)).toEqual({
        status: 'needs_grown_up',
        reason: 'choose',
      });
    }
  });
  it('asks for a grown-up when there are no profiles', () => {
    expect(resolveChild([], 'a')).toEqual({ status: 'needs_grown_up', reason: 'none' });
  });
});

describe('which adventure', () => {
  const all = [
    adventure('both', ['4-5', '6-8']),
    adventure('young', ['4-5']),
    adventure('big', ['6-8']),
  ];
  const draws = [0, 0.25, 0.5, 0.75, 0.999];
  const picks = (list: AdventureSummary[], previous?: string) =>
    new Set(draws.map((draw) => chooseAdventure(list, child('a'), previous, () => draw)?.id));

  it('offers every adventure for the age band and no other', () => {
    expect(picks(all)).toEqual(new Set(['both', 'young']));
  });
  it('avoids the previous adventure when there is another', () => {
    expect(picks(all, 'both')).toEqual(new Set(['young']));
  });
  it('repeats the only suitable adventure', () => {
    expect(picks([adventure('young', ['4-5'])], 'young')).toEqual(new Set(['young']));
  });
  it('picks nothing rather than an adventure for another age', () => {
    expect(picks([adventure('big', ['6-8'])])).toEqual(new Set([undefined]));
    expect(picks([])).toEqual(new Set([undefined]));
  });
});
