import type { Pack } from '@adventure-buddy/adventure-engine';
import { extractLines, type NarrationLocale } from './extract.ts';
import type { NarrationLock } from './lock.ts';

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
}

/** Lines that need a person come first: failed checks, then new, rejected, broken, approved. */
function priority(line: ReviewLine): number {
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

const problemText: Record<Exclude<LineStatus, 'approved'>, string> = {
  generated: 'not reviewed yet',
  rejected: 'rejected: generate a new take and review it',
  missing: 'has no narration recording',
  'unknown-recording': 'its recording is not in the lock file',
  outdated: 'its text changed after the recording was made',
  // Trust mode (ADR 0010 §4) is not built yet, so no track can be trusted.
  'auto-approved': 'auto-approved, but no voice track is trusted',
};

/**
 * Why a pack is not ready to publish with narration, in `supervised` mode: every narrated node
 * must carry the exact recording a person approved. Empty when it is ready.
 */
export function approvalProblems(pack: Pack, lock: NarrationLock, locale: NarrationLocale) {
  if (lock.contentKey !== pack.contentKey) {
    return [`the lock file is for "${lock.contentKey}", not "${pack.contentKey}"`];
  }
  const problems: string[] = [];
  for (const { nodeKey, status } of reviewLines(pack, lock, locale)) {
    if (status !== 'approved') problems.push(`node "${nodeKey}": ${problemText[status]}`);
  }
  return problems;
}
