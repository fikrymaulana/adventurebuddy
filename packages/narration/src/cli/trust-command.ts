import { writeFileAtomic } from '../pack-writer.ts';
import {
  demote,
  promote,
  serialiseTrust,
  trackRecord,
  TRUST_THRESHOLDS,
  type Track,
  type TrustRegistry,
} from '../trust.ts';
import { exists, readTrustFile } from './files.ts';

export interface TrustCommand {
  trustPath: string;
  action:
    | { kind: 'list' }
    | { kind: 'promote'; track: string }
    | { kind: 'demote'; track: string; reason: string };
  /**
   * Asks the owner to confirm a promotion and resolves true only on a clear yes. The CLI asks on
   * a terminal and refuses without one, so no script can promote a track on its own.
   */
  confirm: (question: string) => Promise<boolean>;
  log: (line: string) => void;
  now?: () => Date;
}

function describeTrack(id: string, track: Track): string[] {
  const record = trackRecord(track);
  const t = TRUST_THRESHOLDS;
  const lines = [
    `${id}  ${track.mode.toUpperCase()}  ${track.profile}/${track.locale}  ` +
      `${track.engine.id} ${track.engine.version}`,
    `  approved lines   ${String(record.approvedLines)} (needs ${String(t.approvedLines)})`,
    `  packs            ${String(record.packs)} (needs ${String(t.packs)})`,
    `  recent rejected  ${String(record.recentRejections)} of the last ${String(record.recentDecisions)} ` +
      `(at most ${String(t.maxRecentRejections)} of ${String(t.recentWindow)})`,
    `  spot checks      ${String(record.spotChecks)} heard`,
  ];
  const last = track.changes.at(-1);
  if (last) lines.push(`  last change      ${last.at} ${last.mode}: ${last.reason}`);
  if (track.mode === 'supervised') {
    lines.push(
      record.shortfalls.length === 0
        ? '  ready to promote'
        : `  not ready: ${record.shortfalls.join('; ')}`,
    );
  }
  return lines;
}

/** `narration:trust`: lists voice tracks with their record, promotes or demotes one. */
export async function runTrust(command: TrustCommand): Promise<TrustRegistry> {
  const { trustPath, action, log } = command;
  const now = command.now ?? (() => new Date());
  if (!(await exists(trustPath))) {
    throw new Error(`no trust registry at ${trustPath}: run narration:generate first`);
  }
  const trust = await readTrustFile(trustPath);

  if (action.kind === 'list') {
    const ids = Object.keys(trust.tracks).sort();
    if (ids.length === 0) log('No voice tracks yet.');
    for (const id of ids) {
      const track = trust.tracks[id];
      if (track) for (const line of describeTrack(id, track)) log(line);
    }
    return trust;
  }

  const track = trust.tracks[action.track];
  if (!track) throw new Error(`no voice track "${action.track}"`);
  let next: TrustRegistry;
  if (action.kind === 'promote') {
    // Checked before asking, so the owner is never asked about a track that cannot qualify.
    promote(trust, action.track, now());
    for (const line of describeTrack(action.track, track)) log(line);
    log(
      'Once trusted, lines from this track that pass the automatic checks publish without a ' +
        `person; ${String(TRUST_THRESHOLDS.spotCheckRate * 100)}% are still drawn for a spot check.`,
    );
    const yes = await command.confirm(`Type the track id ${action.track} to promote it: `);
    if (!yes) {
      log('Not promoted.');
      return trust;
    }
    next = promote(trust, action.track, now());
    log(`Voice track ${action.track} is trusted.`);
  } else {
    next = demote(trust, action.track, action.reason, now());
    log(`Voice track ${action.track} is supervised again.`);
  }
  await writeFileAtomic(trustPath, serialiseTrust(next));
  return next;
}
