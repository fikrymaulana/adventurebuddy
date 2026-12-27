import { keySchema } from '@adventure-buddy/adventure-engine';
import { z } from 'zod';
import { canonicalJson, sha256Hex } from './canonical.ts';
import type { VoiceSettings } from './engine.ts';

/**
 * Trust mode (ADR 0010 §4). Trust belongs to a voice track: the fingerprint of everything that
 * shapes a voice except the text and the seed. A new track always starts supervised; only the
 * owner promotes one, and a rejected spot check or a run of failed checks demotes it.
 */

/** The thresholds the owner accepted on 2026-12-26 (ADR 0010, owner decision 4). */
export const TRUST_THRESHOLDS = {
  approvedLines: 50,
  packs: 2,
  recentWindow: 30,
  maxRecentRejections: 1,
  spotCheckRate: 0.1,
  /** Consecutive new lines failing an automatic check that demote a trusted track. */
  failedChecksToDemote: 3,
} as const;

const trackIdSchema = z.string().regex(/^[0-9a-f]{16}$/);
const MAX_EVENTS = 5000;

const eventSchema = z
  .object({
    at: z.iso.datetime(),
    contentKey: keySchema,
    nodeKey: keySchema,
    sha256: z.string().regex(/^[0-9a-f]{64}$/),
    decision: z.enum(['approved', 'rejected']),
    /** Whether the line was auto-approved when the person listened to it. */
    spotCheck: z.boolean(),
  })
  .strict();
export type TrustEvent = z.infer<typeof eventSchema>;

const changeSchema = z
  .object({
    at: z.iso.datetime(),
    mode: z.enum(['supervised', 'trusted']),
    /** Why the mode changed, e.g. "promoted by the owner" or the demotion's cause. */
    reason: z.string().min(1).max(300),
  })
  .strict();

const trackSchema = z
  .object({
    profile: keySchema,
    locale: z.string().min(2).max(35),
    engine: z.object({ id: z.string().min(1), version: z.string().min(1) }).strict(),
    postProcess: z.string().min(1),
    settingsSha256: z.string().regex(/^[0-9a-f]{64}$/),
    mode: z.enum(['supervised', 'trusted']),
    /** Every mode change, oldest first. */
    changes: z.array(changeSchema).max(1000).default([]),
    /** New lines failing an automatic check in a row, while trusted. */
    failedChecksInARow: z.number().int().min(0).default(0),
    /** People's decisions, oldest first. */
    events: z.array(eventSchema).max(MAX_EVENTS).default([]),
  })
  .strict();
export type Track = z.infer<typeof trackSchema>;
export type TrackMode = Track['mode'];

/**
 * `narration.trust.json`, private and beside the narration config: every voice track's mode
 * and record, across all packs.
 */
export const trustRegistrySchema = z
  .object({
    schemaVersion: z.literal(1),
    tracks: z.record(trackIdSchema, trackSchema),
  })
  .strict();
export type TrustRegistry = z.infer<typeof trustRegistrySchema>;

export const emptyTrust = (): TrustRegistry => ({ schemaVersion: 1, tracks: {} });

export const parseTrust = (json: unknown): TrustRegistry => trustRegistrySchema.parse(json);

export function serialiseTrust(trust: TrustRegistry): string {
  return `${JSON.stringify(JSON.parse(canonicalJson(trust)), null, 2)}\n`;
}

export interface TrackInput {
  profile: string;
  locale: string;
  engine: { id: string; version: string };
  settings: VoiceSettings;
  postProcess: string;
}

/** A track's id: 16 hex characters of the fingerprint's sha256. */
export function trackId(input: TrackInput): string {
  return sha256Hex(
    canonicalJson({
      profile: input.profile,
      locale: input.locale,
      engine: input.engine,
      settings: input.settings,
      postProcess: input.postProcess,
    }),
  ).slice(0, 16);
}

/** Adds the track as supervised if it is new. Never changes a known track. */
export function ensureTrack(trust: TrustRegistry, input: TrackInput): TrustRegistry {
  const id = trackId(input);
  if (trust.tracks[id]) return trust;
  const track: Track = {
    profile: input.profile,
    locale: input.locale,
    engine: { id: input.engine.id, version: input.engine.version },
    postProcess: input.postProcess,
    settingsSha256: sha256Hex(canonicalJson(input.settings)),
    mode: 'supervised',
    changes: [],
    failedChecksInARow: 0,
    events: [],
  };
  return { ...trust, tracks: { ...trust.tracks, [id]: track } };
}

export const isTrusted = (trust: TrustRegistry | undefined, id: string | undefined) =>
  id !== undefined && trust?.tracks[id]?.mode === 'trusted';

function withTrack(trust: TrustRegistry, id: string, track: Track): TrustRegistry {
  return { ...trust, tracks: { ...trust.tracks, [id]: track } };
}

function demoted(track: Track, at: Date, reason: string): Track {
  if (track.mode !== 'trusted') return track;
  return {
    ...track,
    mode: 'supervised',
    failedChecksInARow: 0,
    changes: [...track.changes, { at: at.toISOString(), mode: 'supervised', reason }],
  };
}

/**
 * Records a person's decision on a line of the track. Rejecting a line that was auto-approved
 * demotes the track at once.
 */
export function recordDecision(
  trust: TrustRegistry,
  id: string,
  event: Omit<TrustEvent, 'at'>,
  now: Date = new Date(),
): TrustRegistry {
  const track = trust.tracks[id];
  if (!track) return trust;
  const events = [...track.events, { ...event, at: now.toISOString() }].slice(-MAX_EVENTS);
  let next: Track = { ...track, events };
  if (event.decision === 'rejected' && event.spotCheck) {
    next = demoted(
      next,
      now,
      `spot check rejected: node "${event.nodeKey}" of "${event.contentKey}"`,
    );
  }
  return withTrack(trust, id, next);
}

/**
 * Adds a person's approval that was made before the line had a voice track (a lock entry written
 * before trust mode existed), at the time it was made. Adds nothing if the track already holds a
 * decision on that recording, so running it again changes nothing.
 */
export function recordPastApproval(
  trust: TrustRegistry,
  id: string,
  event: Pick<TrustEvent, 'contentKey' | 'nodeKey' | 'sha256'>,
  at: string,
): TrustRegistry {
  const track = trust.tracks[id];
  if (!track) return trust;
  const known = track.events.some(
    (past) =>
      past.sha256 === event.sha256 &&
      past.contentKey === event.contentKey &&
      past.nodeKey === event.nodeKey,
  );
  if (known) return trust;
  const added: TrustEvent = { ...event, at, decision: 'approved', spotCheck: false };
  // Keep the events oldest first: the recent-decision window reads their order.
  const events = [...track.events, added]
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .slice(-MAX_EVENTS);
  return withTrack(trust, id, { ...track, events });
}

/** Records one newly generated line's automatic checks; a run of failures demotes the track. */
export function recordChecks(
  trust: TrustRegistry,
  id: string,
  passed: boolean,
  now: Date = new Date(),
): TrustRegistry {
  const track = trust.tracks[id];
  if (track?.mode !== 'trusted') return trust;
  const failedChecksInARow = passed ? 0 : track.failedChecksInARow + 1;
  let next: Track = { ...track, failedChecksInARow };
  if (failedChecksInARow >= TRUST_THRESHOLDS.failedChecksToDemote) {
    next = demoted(
      next,
      now,
      `${String(failedChecksInARow)} new lines in a row failed an automatic check`,
    );
  }
  return withTrack(trust, id, next);
}

export interface TrackRecord {
  /** Distinct recordings a person approved. */
  approvedLines: number;
  /** Packs those approvals came from. */
  packs: number;
  /** Rejections among the latest decisions, at most `recentWindow` of them. */
  recentRejections: number;
  recentDecisions: number;
  spotChecks: number;
  /** Why the track may not be promoted yet; empty when it may. */
  shortfalls: string[];
}

/** A track's record against the promotion thresholds. */
export function trackRecord(track: Track): TrackRecord {
  // The latest decision for each recording counts, so approving twice is not two lines.
  const latest = new Map<string, TrustEvent>();
  for (const event of track.events) latest.set(event.sha256, event);
  const approved = [...latest.values()].filter((event) => event.decision === 'approved');
  const packs = new Set(approved.map((event) => event.contentKey)).size;
  const recent = track.events.slice(-TRUST_THRESHOLDS.recentWindow);
  const recentRejections = recent.filter((event) => event.decision === 'rejected').length;

  const t = TRUST_THRESHOLDS;
  const shortfalls: string[] = [];
  if (approved.length < t.approvedLines) {
    shortfalls.push(`${String(approved.length)} of ${String(t.approvedLines)} approved lines`);
  }
  if (packs < t.packs)
    shortfalls.push(`approved lines from ${String(packs)} of ${String(t.packs)} packs`);
  if (recent.length < t.recentWindow) {
    shortfalls.push(`${String(recent.length)} of ${String(t.recentWindow)} recent decisions`);
  }
  if (recentRejections > t.maxRecentRejections) {
    shortfalls.push(
      `${String(recentRejections)} rejections in the last ${String(recent.length)} decisions ` +
        `(at most ${String(t.maxRecentRejections)})`,
    );
  }
  return {
    approvedLines: approved.length,
    packs,
    recentRejections,
    recentDecisions: recent.length,
    spotChecks: track.events.filter((event) => event.spotCheck).length,
    shortfalls,
  };
}

/** Promotes a track the owner confirmed. Refuses while any threshold is not met. */
export function promote(trust: TrustRegistry, id: string, now: Date = new Date()): TrustRegistry {
  const track = trust.tracks[id];
  if (!track) throw new Error(`no voice track "${id}"`);
  if (track.mode === 'trusted') throw new Error(`voice track "${id}" is already trusted`);
  const { shortfalls } = trackRecord(track);
  if (shortfalls.length > 0) {
    throw new Error(`voice track "${id}" is not ready: ${shortfalls.join('; ')}`);
  }
  return withTrack(trust, id, {
    ...track,
    mode: 'trusted',
    failedChecksInARow: 0,
    changes: [
      ...track.changes,
      { at: now.toISOString(), mode: 'trusted', reason: 'promoted by the owner' },
    ],
  });
}

/** Returns a track to supervised by hand. */
export function demote(
  trust: TrustRegistry,
  id: string,
  reason: string,
  now: Date = new Date(),
): TrustRegistry {
  const track = trust.tracks[id];
  if (!track) throw new Error(`no voice track "${id}"`);
  if (track.mode !== 'trusted') throw new Error(`voice track "${id}" is not trusted`);
  return withTrack(trust, id, demoted(track, now, reason));
}
