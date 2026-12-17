import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { Database } from '../client.ts';
import { childProfiles, type ChildPreferencesRow } from '../schema/accounts.ts';
import { OPEN_SESSION_STATUSES, type AGE_BANDS } from '../schema/enums.ts';
import { adventureSessions } from '../schema/sessions.ts';

type AgeBand = (typeof AGE_BANDS)[number];

export interface ChildProfile {
  id: string;
  userId: string;
  nickname: string;
  ageBand: AgeBand;
  preferences: ChildPreferencesRow;
  createdAt: Date;
  updatedAt: Date;
}

const profileColumns = {
  id: childProfiles.id,
  userId: childProfiles.userId,
  nickname: childProfiles.nickname,
  ageBand: childProfiles.ageBand,
  preferences: childProfiles.preferences,
  createdAt: childProfiles.createdAt,
  updatedAt: childProfiles.updatedAt,
};

/** Every read and write is scoped to the owning parent and to profiles that are not deleted. */
function ownedBy(userId: string, childProfileId: string) {
  return and(
    eq(childProfiles.id, childProfileId),
    eq(childProfiles.userId, userId),
    isNull(childProfiles.deletedAt),
  );
}

export async function createChildProfile(
  db: Database,
  input: { userId: string; nickname: string; ageBand: AgeBand; preferences?: ChildPreferencesRow },
): Promise<ChildProfile> {
  const [profile] = await db
    .insert(childProfiles)
    .values({
      userId: input.userId,
      nickname: input.nickname,
      ageBand: input.ageBand,
      preferences: input.preferences ?? {},
    })
    .returning(profileColumns);
  if (!profile) throw new Error('insert returned no row');
  return profile;
}

export async function listChildProfiles(db: Database, userId: string): Promise<ChildProfile[]> {
  return db
    .select(profileColumns)
    .from(childProfiles)
    .where(and(eq(childProfiles.userId, userId), isNull(childProfiles.deletedAt)))
    .orderBy(asc(childProfiles.createdAt), asc(childProfiles.id));
}

export async function findChildProfile(
  db: Database,
  input: { userId: string; childProfileId: string },
): Promise<ChildProfile | undefined> {
  const [profile] = await db
    .select(profileColumns)
    .from(childProfiles)
    .where(ownedBy(input.userId, input.childProfileId));
  return profile;
}

/** Returns undefined when the profile does not exist, belongs to another parent, or is deleted. */
export async function updateChildProfile(
  db: Database,
  input: {
    userId: string;
    childProfileId: string;
    changes: { nickname?: string; ageBand?: AgeBand; preferences?: ChildPreferencesRow };
  },
): Promise<ChildProfile | undefined> {
  const { nickname, ageBand, preferences } = input.changes;
  const [profile] = await db
    .update(childProfiles)
    .set({
      ...(nickname === undefined ? {} : { nickname }),
      ...(ageBand === undefined ? {} : { ageBand }),
      ...(preferences === undefined ? {} : { preferences }),
      updatedAt: sql`now()`,
    })
    .where(ownedBy(input.userId, input.childProfileId))
    .returning(profileColumns);
  return profile;
}

/**
 * Soft-deletes a profile and abandons its open sessions in one transaction. Returns false when the
 * profile does not exist, belongs to another parent, or is already deleted.
 */
export async function softDeleteChildProfile(
  db: Database,
  input: { userId: string; childProfileId: string },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const deleted = await tx
      .update(childProfiles)
      .set({ deletedAt: sql`now()` })
      .where(ownedBy(input.userId, input.childProfileId))
      .returning({ id: childProfiles.id });
    if (deleted.length === 0) return false;
    await tx
      .update(adventureSessions)
      .set({ status: 'abandoned', lastActivityAt: sql`now()` })
      .where(
        and(
          eq(adventureSessions.childProfileId, input.childProfileId),
          inArray(adventureSessions.status, [...OPEN_SESSION_STATUSES]),
        ),
      );
    return true;
  });
}
