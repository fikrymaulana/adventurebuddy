import { describe, expect, it } from 'vitest';
import { createFakeEngine, mp3Passthrough } from './fake-engine.ts';
import { generateNarration } from './generate.ts';
import type { NarrationLock } from './lock.ts';
import { approvalProblems, recordReview, reviewLines } from './review.ts';
import { demoPack, fakeConfig } from './test-helpers.ts';

const at = new Date('2026-12-26T10:00:00.000Z');

async function narrated() {
  return generateNarration({
    pack: demoPack(),
    locale: 'en',
    config: fakeConfig(),
    engines: { fake: createFakeEngine() },
    postProcessor: mp3Passthrough,
    hasMedia: () => Promise.resolve(false),
    now: () => at,
  });
}

function approveAll(lock: NarrationLock) {
  let next = lock;
  for (const [key, entry] of Object.entries(lock.entries)) {
    next = recordReview(next, key, entry.output.sha256, 'approved', at);
  }
  return next;
}

const sha = (lock: NarrationLock, key: string) => lock.entries[key]?.output.sha256 ?? '';

describe('reviewLines', () => {
  it('lists every line as needing review after generation', async () => {
    const { pack, lock } = await narrated();
    const lines = reviewLines(pack, lock, 'en');
    expect(lines).toHaveLength(9);
    expect(lines.every((line) => line.status === 'generated')).toBe(true);
    expect(lines.every((line) => line.sha256 !== undefined)).toBe(true);
  });

  it('puts failed checks first and approved lines last', async () => {
    const { pack, lock } = await narrated();
    const [first, second] = Object.keys(lock.entries);
    if (!first || !second) throw new Error('no lines');
    let next = recordReview(lock, first, sha(lock, first), 'approved', at);
    const entry = next.entries[second];
    if (!entry) throw new Error('no entry');
    next = {
      ...next,
      entries: {
        ...next.entries,
        [second]: { ...entry, checks: { durationSeconds: 1, issues: ['too short'] } },
      },
    };
    const lines = reviewLines(pack, next, 'en');
    expect(lines[0]).toMatchObject({ nodeKey: second, issues: ['too short'] });
    expect(lines.at(-1)).toMatchObject({ nodeKey: first, status: 'approved' });
  });

  it('notices a missing recording, a recording not in the lock file, and changed text', async () => {
    const { pack, lock } = await narrated();
    const [missing, swapped, edited] = Object.keys(lock.entries);
    if (!missing || !swapped || !edited) throw new Error('no lines');
    const copy = structuredClone(pack);
    const missingNode = copy.nodes[missing];
    if (missingNode) delete missingNode.audio;
    const swappedAudio = copy.nodes[swapped]?.audio;
    const asset = swappedAudio === undefined ? undefined : copy.assets[swappedAudio];
    if (asset) asset.sha256 = 'f'.repeat(64);
    const changedLock = structuredClone(lock);
    const editedEntry = changedLock.entries[edited];
    if (editedEntry) editedEntry.text = 'Something else.';

    const status = Object.fromEntries(
      reviewLines(copy, changedLock, 'en').map((line) => [line.nodeKey, line.status]),
    );
    expect(status[missing]).toBe('missing');
    expect(status[swapped]).toBe('unknown-recording');
    expect(status[edited]).toBe('outdated');
  });
});

describe('recordReview', () => {
  it('records the decision and when it was made, without changing the input', async () => {
    const { lock } = await narrated();
    const key = Object.keys(lock.entries)[0] ?? '';
    const next = recordReview(lock, key, sha(lock, key), 'rejected', at);
    expect(next.entries[key]?.review).toEqual({ state: 'rejected', at: at.toISOString() });
    expect(lock.entries[key]?.review.state).toBe('generated');
  });

  it('refuses a decision on a recording that is not the current one', async () => {
    const { lock } = await narrated();
    const key = Object.keys(lock.entries)[0] ?? '';
    expect(() => recordReview(lock, key, '0'.repeat(64), 'approved')).toThrow(/newer recording/);
    expect(() => recordReview(lock, 'nope', '0'.repeat(64), 'approved')).toThrow(/no recording/);
  });
});

describe('approvalProblems', () => {
  it('passes only when every line is approved', async () => {
    const { pack, lock } = await narrated();
    expect(approvalProblems(pack, lock, 'en')).toHaveLength(9);
    expect(approvalProblems(pack, approveAll(lock), 'en')).toEqual([]);
  });

  it('does not accept auto-approved lines without a trusted voice track', async () => {
    const { pack, lock } = await narrated();
    const approved = approveAll(lock);
    const key = Object.keys(approved.entries)[0] ?? '';
    const copy = structuredClone(approved);
    const entry = copy.entries[key];
    if (entry) entry.review = { state: 'auto-approved', at: at.toISOString() };
    expect(approvalProblems(pack, copy, 'en')).toEqual([
      `node "${key}": auto-approved, but its voice track is not trusted now`,
    ]);
  });

  it('fails a pack without narration, and a lock file for another pack', async () => {
    const pack = demoPack();
    const { lock } = await narrated();
    expect(approvalProblems(pack, approveAll(lock), 'en')[0]).toMatch(/has no narration recording/);
    expect(approvalProblems(pack, { ...lock, contentKey: 'other' }, 'en')).toEqual([
      'the lock file is for "other", not "colour-hunt"',
    ]);
  });
});
