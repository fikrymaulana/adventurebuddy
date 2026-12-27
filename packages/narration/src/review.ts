import type { Pack } from '@adventure-buddy/adventure-engine';
import { extractLines, type NarrationLocale } from './extract.ts';
import type { NarrationLock } from './lock.ts';
import { isTrusted, recordDecision, type TrustRegistry } from './trust.ts';

/**
 * Where a line stands for publishing (ADR 0010 §4). The lock file's review states, plus three
 * problems that only show when the pack and its lock file are read together.
 */
export type LineStatus =
  | 'generated'
  | 'approved'
  | 'auto-approved'
  | 'rejected'
  /** The node has no narration recording. */
  | 'missing'
  /** The node's recording is not the one the lock file describes. */
  | 'unknown-recording'
  /** The lock file's text is not what the node says now. */
  | 'outdated';

export interface ReviewLine {
  nodeKey: string;
  text: string;
  /** What the engine was given, when the lexicon changed the text. */
  spoken?: string;
  status: LineStatus;
  /** The recording to listen to: the pack's, or for a rejected line the rejected take. */
  sha256?: string;
  durationSeconds?: number;
  issues: string[];
  reviewedAt?: string;
  /** An auto-approved line drawn for a person to listen to. */
  spotCheck?: boolean;
}

/**
 * Lines that need a person come first: spot checks, failed checks, then new, rejected, broken,
 * approved.
 */
function priority(line: ReviewLine): number {
  if (line.spotCheck) return -1;
  if (line.status === 'generated') return line.issues.length > 0 ? 0 : 1;
  if (line.status === 'rejected') return 2;
  if (line.status === 'approved' || line.status === 'auto-approved') return 4;
  return 3;
}

/** Every narrated line of a pack with its review status, in the order to listen to them. */
export function reviewLines(pack: Pack, lock: NarrationLock, locale: NarrationLocale) {
  const lines: ReviewLine[] = [];
  for (const line of extractLines(pack, locale)) {
    const node = pack.nodes[line.nodeKey];
    const asset = node?.audio === undefined ? undefined : pack.assets[node.audio];
    const entry = lock.entries[line.nodeKey];
    const base = { nodeKey: line.nodeKey, text: line.text, issues: entry?.checks?.issues ?? [] };
    const recording = entry
      ? {
          sha256: entry.output.sha256,
          ...(entry.spoken === undefined ? {} : { spoken: entry.spoken }),
          ...(entry.checks ? { durationSeconds: entry.checks.durationSeconds } : {}),
          ...(entry.review.at === undefined ? {} : { reviewedAt: entry.review.at }),
          ...(entry.review.spotCheck === 'pending' ? { spotCheck: true } : {}),
        }
      : {};

    let status: LineStatus;
    if (entry?.review.state === 'rejected') status = 'rejected';
    else if (!asset) status = 'missing';
    else if (entry?.output.sha256 !== asset.sha256) status = 'unknown-recording';
    else if (entry.text !== line.text || entry.locale !== locale) status = 'outdated';
    else status = entry.review.state;

    lines.push({
      ...base,
      status,
      ...(status === 'missing' || status === 'unknown-recording' ? {} : recording),
    });
  }
  return lines.sort((a, b) => priority(a) - priority(b));
}

export type ReviewDecision = 'approved' | 'rejected';

/**
 * Records a person's decision on one line. The caller passes the recording that was played, so
 * a page left open over an older take can never approve the new one unheard.
 */
export function recordReview(
  lock: NarrationLock,
  nodeKey: string,
  sha256: string,
  decision: ReviewDecision,
  now: Date = new Date(),
): NarrationLock {
  const entry = lock.entries[nodeKey];
  if (!entry) throw new Error(`node "${nodeKey}" has no recording in the lock file`);
  if (entry.output.sha256 !== sha256) {
    throw new Error(`node "${nodeKey}" has a newer recording: reload and listen again`);
  }
  return {
    ...lock,
    entries: {
      ...lock.entries,
      [nodeKey]: { ...entry, review: { state: decision, at: now.toISOString() } },
    },
  };
}

/**
 * A person's decision recorded in both files: the lock file, and the voice track's record in
 * the trust registry. Rejecting an auto-approved line demotes its track (ADR 0010 §4).
 */
export function recordReviewAndTrust(
  lock: NarrationLock,
  trust: TrustRegistry,
  nodeKey: string,
  sha256: string,
  decision: ReviewDecision,
  now: Date = new Date(),
): { lock: NarrationLock; trust: TrustRegistry } {
  const entry = lock.entries[nodeKey];
  const next = recordReview(lock, nodeKey, sha256, decision, now);
  if (entry?.track === undefined) return { lock: next, trust };
  return {
    lock: next,
    trust: recordDecision(
      trust,
      entry.track,
      {
        contentKey: lock.contentKey,
        nodeKey,
        sha256,
        decision,
        spotCheck: entry.review.state === 'auto-approved',
      },
      now,
    ),
  };
}

const problemText: Record<Exclude<LineStatus, 'approved'>, string> = {
  generated: 'not reviewed yet',
  rejected: 'rejected: generate a new take and review it',
  missing: 'has no narration recording',
  'unknown-recording': 'its recording is not in the lock file',
  outdated: 'its text changed after the recording was made',
  'auto-approved': 'auto-approved, but its voice track is not trusted now',
};

/**
 * Why a pack is not ready to publish with narration: every narrated node must carry the exact
 * recording a person approved, or one auto-approved by a voice track that is trusted now
 * (ADR 0010 §4). Pending spot checks do not block. Empty when it is ready.
 */
export function approvalProblems(
  pack: Pack,
  lock: NarrationLock,
  locale: NarrationLocale,
  trust?: TrustRegistry,
) {
  if (lock.contentKey !== pack.contentKey) {
    return [`the lock file is for "${lock.contentKey}", not "${pack.contentKey}"`];
  }
  const problems: string[] = [];
  for (const { nodeKey, status } of reviewLines(pack, lock, locale)) {
    if (status === 'approved') continue;
    if (status === 'auto-approved' && isTrusted(trust, lock.entries[nodeKey]?.track)) continue;
    problems.push(`node "${nodeKey}": ${problemText[status]}`);
  }
  return problems;
}
