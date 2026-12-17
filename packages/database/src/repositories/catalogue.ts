import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '../client.ts';
import { adventureCatalogue } from '../schema/content.ts';
import type { ADVENTURE_SETTINGS, AGE_BANDS, SUPERVISION_LEVELS } from '../schema/enums.ts';

export interface AdventureSummaryRow {
  id: string;
  title: string;
  summary: string;
  ageBands: (typeof AGE_BANDS)[number][];
  estimatedMinutes: number;
  activityCategories: string[];
  supervisionLevel: (typeof SUPERVISION_LEVELS)[number];
  setting: (typeof ADVENTURE_SETTINGS)[number];
}

export interface AdventureDetailRow extends AdventureSummaryRow {
  parentPreview: string;
  requiredMaterials: string[];
  /** Server-only: used to load and pin the pack when a session starts. Not part of the DTO. */
  contentKey: string;
  publishedVersion: string;
}

const summaryColumns = {
  id: adventureCatalogue.id,
  title: adventureCatalogue.title,
  summary: adventureCatalogue.summary,
  ageBands: adventureCatalogue.ageBands,
  estimatedMinutes: adventureCatalogue.estimatedMinutes,
  activityCategories: adventureCatalogue.activityCategories,
  supervisionLevel: adventureCatalogue.supervisionLevel,
  setting: adventureCatalogue.setting,
};

const isPublished = eq(adventureCatalogue.status, 'published');

/** Published adventures only. Draft and withdrawn entries are never listed. */
export async function listPublishedAdventures(db: Database): Promise<AdventureSummaryRow[]> {
  return db
    .select(summaryColumns)
    .from(adventureCatalogue)
    .where(isPublished)
    .orderBy(asc(adventureCatalogue.title), asc(adventureCatalogue.id));
}

export async function findPublishedAdventure(
  db: Database,
  adventureId: string,
): Promise<AdventureDetailRow | undefined> {
  const [row] = await db
    .select({
      ...summaryColumns,
      parentPreview: adventureCatalogue.parentPreview,
      requiredMaterials: adventureCatalogue.requiredMaterials,
      contentKey: adventureCatalogue.contentKey,
      publishedVersion: adventureCatalogue.publishedVersion,
    })
    .from(adventureCatalogue)
    .where(and(eq(adventureCatalogue.id, adventureId), isPublished));
  // A published entry always has a version (check constraint); narrow the type for callers.
  if (row?.publishedVersion == null) return undefined;
  return { ...row, publishedVersion: row.publishedVersion };
}
