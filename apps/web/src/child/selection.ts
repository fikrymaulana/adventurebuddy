import type { AdventureSummary, ChildProfileResponse } from '@adventure-buddy/contracts';

export type ChildResolution =
  | { status: 'ready'; child: ChildProfileResponse }
  /** `none`: no profiles yet. `choose`: several, and no valid choice on this device. */
  | { status: 'needs_grown_up'; reason: 'none' | 'choose' };

/**
 * Who is playing, without asking the child. With several profiles only a grown-up's earlier
 * choice counts: guessing could offer activities meant for another age band.
 */
export function resolveChild(
  children: readonly ChildProfileResponse[],
  rememberedId: string | undefined,
): ChildResolution {
  const [first] = children;
  if (!first) return { status: 'needs_grown_up', reason: 'none' };
  if (children.length === 1) return { status: 'ready', child: first };
  const remembered = children.find((child) => child.id === rememberedId);
  return remembered
    ? { status: 'ready', child: remembered }
    : { status: 'needs_grown_up', reason: 'choose' };
}

/**
 * A random adventure for the child's age band, avoiding the previous one when there is another.
 * Undefined when nothing suits the child: never falls back to another age band.
 */
export function chooseAdventure(
  adventures: readonly AdventureSummary[],
  child: ChildProfileResponse,
  previousId: string | undefined,
  random: () => number = Math.random,
): AdventureSummary | undefined {
  const eligible = adventures.filter((adventure) => adventure.ageBands.includes(child.ageBand));
  const fresh = eligible.filter((adventure) => adventure.id !== previousId);
  const pool = fresh.length > 0 ? fresh : eligible;
  return pool[Math.floor(random() * pool.length)];
}
