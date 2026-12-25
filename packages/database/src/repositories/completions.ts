import { and, desc, eq, isNull } from 'drizzle-orm';
import type { Database } from '../client.ts';
import { adventureCatalogue } from '../schema/content.ts';
import { childProfiles } from '../schema/accounts.ts';
import { adventureCompletions } from '../schema/sessions.ts';

export interface Completion {
  id: string;
  sessionId: string;
  adventureId: string;
  title: string;
  completedAt: Date;
  rewardKey: string | null;
}

/** A child's completions, newest first, only if the child is an active profile of `userId`. */
export async function listCompletionsForChild(
  db: Database,
  input: { userId: string; childProfileId: string },
): Promise<Completion[]> {
  return db
    .select({
      id: adventureCompletions.id,
      sessionId: adventureCompletions.sessionId,
      adventureId: adventureCompletions.adventureId,
      title: adventureCatalogue.title,
      completedAt: adventureCompletions.completedAt,
      rewardKey: adventureCompletions.rewardKey,
    })
    .from(adventureCompletions)
    .innerJoin(adventureCatalogue, eq(adventureCatalogue.id, adventureCompletions.adventureId))
    .innerJoin(childProfiles, eq(childProfiles.id, adventureCompletions.childProfileId))
    .where(
      and(
        eq(adventureCompletions.childProfileId, input.childProfileId),
        eq(childProfiles.userId, input.userId),
        isNull(childProfiles.deletedAt),
      ),
    )
    .orderBy(desc(adventureCompletions.completedAt), desc(adventureCompletions.id));
}
