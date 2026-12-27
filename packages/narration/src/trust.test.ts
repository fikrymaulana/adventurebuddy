import { describe, expect, it } from 'vitest';
import type { RecordingInspector } from './engine.ts';
import { createFakeEngine, mp3Passthrough } from './fake-engine.ts';
import { generateNarration, type GenerateOptions } from './generate.ts';
import { approvalProblems, recordReviewAndTrust, reviewLines } from './review.ts';
import { demoPack, fakeConfig } from './test-helpers.ts';
import {
  demote,
  emptyTrust,
  ensureTrack,
  parseTrust,
  promote,
  recordChecks,
  recordDecision,
  recordPastApproval,
  serialiseTrust,
  trackId,
  trackRecord,
  type TrackInput,
  type TrustRegistry,
} from './trust.ts';

const at = new Date('2026-12-26T10:00:00.000Z');
const input: TrackInput = {
  profile: 'narrator',
  locale: 'en',
  engine: { id: 'fake', version: '1' },
  settings: { format: 'mp3' },
  // The demo pack's lines are made with mp3Passthrough, whose version this is.
  postProcess: mp3Passthrough.version,
};
const id = trackId(input);
const hex = (n: number) => n.toString(16).padStart(64, '0');

/** A track with `approved` approvals spread over `packs` packs, then `rejected` rejections. */
function withRecord(approved: number, packs: number, rejected = 0): TrustRegistry {
  let trust = ensureTrack(emptyTrust(), input);
  for (let n = 0; n < approved + rejected; n += 1) {
    trust = recordDecision(
      trust,
      id,
      {
        contentKey: `pack-${String(n % packs)}`,
        nodeKey: `node-${String(n)}`,
        sha256: hex(n),
        decision: n < approved ? 'approved' : 'rejected',
        spotCheck: false,
      },
      at,
    );
  }
  return trust;
}

function fail(): never {
  throw new Error('no track');
}

const trusted = () => promote(withRecord(50, 2), id, at);
const passing: RecordingInspector = {
  inspect: () => Promise.resolve({ durationSeconds: 2, issues: [] }),
};
const failing: RecordingInspector = {
  inspect: () => Promise.resolve({ durationSeconds: 9, issues: ['too slow'] }),
};

/** The demo pack with one voice, so every line belongs to the same track. */
function run(overrides: Partial<GenerateOptions> = {}) {
  return generateNarration({
    pack: demoPack(),
    locale: 'en',
    config: fakeConfig({
      characters: {},
      profiles: { narrator: { en: { engine: 'fake', settings: { format: 'mp3' } } } },
    }),
    engines: { fake: createFakeEngine() },
    postProcessor: mp3Passthrough,
    hasMedia: () => Promise.resolve(false),
    now: () => at,
    ...overrides,
  });
}

describe('voice tracks', () => {
  it('fingerprint everything that shapes the voice', () => {
    expect(id).toMatch(/^[0-9a-f]{16}$/);
    expect(trackId({ ...input })).toBe(id);
    for (const changed of [
      { ...input, profile: 'dragon' },
      { ...input, engine: { id: 'fake', version: '2' } },
      { ...input, settings: { format: 'wav' } },
      { ...input, postProcess: 'ffmpeg-1' },
    ]) {
      expect(trackId(changed)).not.toBe(id);
    }
  });

  it('start supervised, and a known track is never reset', () => {
    const trust = ensureTrack(emptyTrust(), input);
    expect(trust.tracks[id]?.mode).toBe('supervised');
    const promoted = promote(withRecord(50, 2), id, at);
    expect(ensureTrack(promoted, input)).toBe(promoted);
  });

  it('round-trip through the registry file', () => {
    const trust = trusted();
    expect(parseTrust(JSON.parse(serialiseTrust(trust)))).toEqual(trust);
    expect(() => parseTrust({ schemaVersion: 1, tracks: { bad: {} } })).toThrow();
  });
});

describe('promotion', () => {
  it('needs 50 approved lines from 2 packs and 30 recent decisions', () => {
    expect(trackRecord(withRecord(49, 2).tracks[id] ?? ({} as never)).shortfalls).toEqual([
      '49 of 50 approved lines',
    ]);
    expect(() => promote(withRecord(60, 1), id, at)).toThrow('from 1 of 2 packs');
    expect(() => promote(withRecord(20, 2), id, at)).toThrow('20 of 30 recent decisions');
    expect(promote(withRecord(50, 2), id, at).tracks[id]).toMatchObject({
      mode: 'trusted',
      changes: [{ at: at.toISOString(), mode: 'trusted', reason: 'promoted by the owner' }],
    });
  });

  it('allows at most 1 rejection among the last 30 decisions', () => {
    expect(() => promote(withRecord(50, 2, 1), id, at)).not.toThrow();
    expect(() => promote(withRecord(50, 2, 2), id, at)).toThrow('2 rejections in the last 30');
  });

  it('counts each recording once, by its latest decision', () => {
    let trust = withRecord(49, 2);
    const again = { contentKey: 'pack-0', nodeKey: 'node-0', sha256: hex(0), spotCheck: false };
    trust = recordDecision(trust, id, { ...again, decision: 'approved' }, at);
    expect(trackRecord(trust.tracks[id] ?? ({} as never)).approvedLines).toBe(49);
  });

  it('refuses an unknown or already trusted track', () => {
    expect(() => promote(emptyTrust(), id, at)).toThrow('no voice track');
    expect(() => promote(trusted(), id, at)).toThrow('already trusted');
  });
});

describe('past approvals', () => {
  it('are kept in time order and never counted twice', () => {
    const late = recordDecision(
      ensureTrack(emptyTrust(), input),
      id,
      { contentKey: 'p', nodeKey: 'b', sha256: hex(2), decision: 'approved', spotCheck: false },
      at,
    );
    const ref = { contentKey: 'p', nodeKey: 'a', sha256: hex(1) };
    const early = '2026-12-20T10:00:00.000Z';
    const added = recordPastApproval(late, id, ref, early);
    expect(added.tracks[id]?.events.map((e) => e.nodeKey)).toEqual(['a', 'b']);
    expect(recordPastApproval(added, id, ref, early)).toBe(added);
    expect(recordPastApproval(added, 'ffffffffffffffff', ref, early)).toBe(added);
  });
});

describe('demotion', () => {
  const spot = {
    contentKey: 'pack-9',
    nodeKey: 'welcome',
    sha256: hex(999),
    spotCheck: true,
  };

  it('follows a rejected spot check at once', () => {
    const trust = recordDecision(trusted(), id, { ...spot, decision: 'rejected' }, at);
    expect(trust.tracks[id]?.mode).toBe('supervised');
    expect(trust.tracks[id]?.changes.at(-1)?.reason).toBe(
      'spot check rejected: node "welcome" of "pack-9"',
    );
    const kept = recordDecision(trusted(), id, { ...spot, decision: 'approved' }, at);
    expect(kept.tracks[id]?.mode).toBe('trusted');
  });

  it('follows 3 new lines in a row failing an automatic check', () => {
    let trust = trusted();
    trust = recordChecks(trust, id, false, at);
    trust = recordChecks(trust, id, false, at);
    trust = recordChecks(trust, id, true, at);
    trust = recordChecks(trust, id, false, at);
    trust = recordChecks(trust, id, false, at);
    expect(trust.tracks[id]?.mode).toBe('trusted');
    trust = recordChecks(trust, id, false, at);
    expect(trust.tracks[id]?.mode).toBe('supervised');
    expect(trust.tracks[id]?.changes.at(-1)?.reason).toMatch(/3 new lines in a row/);
  });

  it('can be done by hand', () => {
    expect(demote(trusted(), id, 'sounded tired', at).tracks[id]?.mode).toBe('supervised');
    expect(() => demote(withRecord(1, 1), id, 'x', at)).toThrow('is not trusted');
  });
});

describe('generating with trust', () => {
  it('needs a person for every line of a supervised track, and registers the track', async () => {
    const result = await run({ inspector: passing });
    expect(result.autoApproved).toEqual([]);
    expect(Object.values(result.lock.entries).every((e) => e.review.state === 'generated')).toBe(
      true,
    );
    expect(Object.values(result.lock.entries).every((e) => e.track === id)).toBe(true);
    expect(result.trust.tracks[id]?.mode).toBe('supervised');
  });

  it('auto-approves lines of a trusted track that pass the checks, drawing spot checks', async () => {
    const draws = [0.05, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.09];
    const result = await run({
      inspector: passing,
      trust: trusted(),
      random: () => draws.shift() ?? 1,
    });
    expect(result.autoApproved).toHaveLength(9);
    expect(result.spotChecks).toHaveLength(2);
    const { pack, lock, trust } = result;
    expect(approvalProblems(pack, lock, 'en', trust)).toEqual([]);
    // Pending spot checks come first on the review page, and do not block publishing.
    const lines = reviewLines(pack, lock, 'en');
    expect(lines.slice(0, 2).every((line) => line.spotCheck)).toBe(true);
    // The same lines need a person once the track is no longer trusted.
    expect(approvalProblems(pack, lock, 'en', demote(trust, id, 'x', at))).toHaveLength(9);
    expect(approvalProblems(pack, lock, 'en')).toHaveLength(9);
  });

  it('never auto-approves a line that failed a check, or one that was not checked', async () => {
    const unchecked = await run({ trust: trusted() });
    expect(unchecked.autoApproved).toEqual([]);

    const checked = await run({ trust: trusted(), inspector: failing });
    expect(checked.autoApproved).toEqual([]);
    expect(checked.flagged).toHaveLength(9);
    // The third failure in a row demotes the track for the rest of the run.
    expect(checked.trust.tracks[id]?.mode).toBe('supervised');
  });

  it('counts approvals made before trust mode once, at the time they were made', async () => {
    const first = await run();
    const approvedAt = '2026-12-25T08:00:00.000Z';
    // A lock written before trust mode: approved by a person, no track, no trust registry.
    const entries = Object.fromEntries(
      Object.entries(first.lock.entries).map(([key, entry]) => {
        const legacy = { ...entry, review: { state: 'approved' as const, at: approvedAt } };
        delete legacy.track;
        return [key, legacy];
      }),
    );
    const lock = { ...first.lock, entries };
    const stored = () => Promise.resolve(true);

    const second = await run({ lock, hasMedia: stored });
    expect(second.generated).toEqual([]);
    expect(second.pastApprovals).toHaveLength(9);
    const events = second.trust.tracks[id]?.events ?? [];
    expect(events).toHaveLength(9);
    expect(
      events.every((e) => e.decision === 'approved' && !e.spotCheck && e.at === approvedAt),
    ).toBe(true);
    expect(trackRecord(second.trust.tracks[id] ?? fail()).approvedLines).toBe(9);

    // Running again adds nothing: each recording is counted once.
    const third = await run({ lock: second.lock, trust: second.trust, hasMedia: stored });
    expect(third.pastApprovals).toEqual([]);
    expect(third.trust.tracks[id]?.events).toHaveLength(9);
  });

  it('records a rejected spot check and demotes the track', async () => {
    const result = await run({ inspector: passing, trust: trusted(), random: () => 0 });
    const [key, entry] = Object.entries(result.lock.entries)[0] ?? [];
    if (!key || !entry) throw new Error('no line');
    const after = recordReviewAndTrust(
      result.lock,
      result.trust,
      key,
      entry.output.sha256,
      'rejected',
      at,
    );
    expect(after.lock.entries[key]?.review).toEqual({ state: 'rejected', at: at.toISOString() });
    expect(after.trust.tracks[id]?.mode).toBe('supervised');
    expect(after.trust.tracks[id]?.events.at(-1)).toMatchObject({
      contentKey: 'colour-hunt',
      nodeKey: key,
      decision: 'rejected',
      spotCheck: true,
    });
    expect(approvalProblems(result.pack, after.lock, 'en', after.trust).length).toBeGreaterThan(1);
  });
});
