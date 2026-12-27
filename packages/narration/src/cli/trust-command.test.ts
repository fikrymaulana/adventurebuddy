import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  emptyTrust,
  ensureTrack,
  parseTrust,
  recordDecision,
  serialiseTrust,
  trackId,
  type TrackInput,
} from '../trust.ts';
import { runTrust, type TrustCommand } from './trust-command.ts';

const at = new Date('2026-12-26T10:00:00.000Z');
const input: TrackInput = {
  profile: 'narrator',
  locale: 'en',
  engine: { id: 'fake', version: '1' },
  settings: {},
  postProcess: 'passthrough',
};
const id = trackId(input);

let root: string;
let trustPath: string;
let log: string[];
let asked: string[];

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'narration-trust-'));
  trustPath = join(root, 'narration.trust.json');
  log = [];
  asked = [];
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function store(approved: number) {
  let trust = ensureTrack(emptyTrust(), input);
  for (let n = 0; n < approved; n += 1) {
    trust = recordDecision(
      trust,
      id,
      {
        contentKey: `pack-${String(n % 2)}`,
        nodeKey: `node-${String(n)}`,
        sha256: n.toString(16).padStart(64, '0'),
        decision: 'approved',
        spotCheck: false,
      },
      at,
    );
  }
  await writeFile(trustPath, serialiseTrust(trust));
}

const command = (action: TrustCommand['action'], answer = true) =>
  runTrust({
    trustPath,
    action,
    confirm: (question) => {
      asked.push(question);
      return Promise.resolve(answer);
    },
    log: (line) => log.push(line),
    now: () => at,
  });

const stored = async () => parseTrust(JSON.parse(await readFile(trustPath, 'utf8')));

describe('narration:trust', () => {
  it('lists each track with its record', async () => {
    await store(10);
    await command({ kind: 'list' });
    expect(log[0]).toMatch(new RegExp(`^${id}  SUPERVISED  narrator/en  fake 1`));
    expect(log).toContain('  approved lines   10 (needs 50)');
    expect(log.at(-1)).toMatch(/not ready: 10 of 50 approved lines/);
  });

  it('refuses to promote before the thresholds, without asking', async () => {
    await store(10);
    await expect(command({ kind: 'promote', track: id })).rejects.toThrow('is not ready');
    expect(asked).toEqual([]);
    expect((await stored()).tracks[id]?.mode).toBe('supervised');
  });

  it('promotes only when the owner confirms', async () => {
    await store(50);
    await command({ kind: 'promote', track: id }, false);
    expect(asked).toHaveLength(1);
    expect((await stored()).tracks[id]?.mode).toBe('supervised');

    await command({ kind: 'promote', track: id }, true);
    expect((await stored()).tracks[id]?.changes).toEqual([
      { at: at.toISOString(), mode: 'trusted', reason: 'promoted by the owner' },
    ]);
  });

  it('demotes by hand with a reason', async () => {
    await store(50);
    await command({ kind: 'promote', track: id });
    await command({ kind: 'demote', track: id, reason: 'new script style' });
    expect((await stored()).tracks[id]?.changes.at(-1)).toMatchObject({
      mode: 'supervised',
      reason: 'new script style',
    });
  });

  it('fails without a registry or for an unknown track', async () => {
    await expect(command({ kind: 'list' })).rejects.toThrow('no trust registry');
    await store(1);
    await expect(command({ kind: 'promote', track: '0'.repeat(16) })).rejects.toThrow(
      'no voice track',
    );
  });
});
