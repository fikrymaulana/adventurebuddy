import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Database, Transaction } from '../client.ts';
import { adventureCatalogue, contentPublications } from '../schema/content.ts';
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
  /** Server-only: SHA-256 of the published pack, checked when the pack is loaded. */
  checksum: string;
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

function publishedDetails(db: Database | Transaction) {
  return db
    .select({
      ...summaryColumns,
      parentPreview: adventureCatalogue.parentPreview,
      requiredMaterials: adventureCatalogue.requiredMaterials,
      contentKey: adventureCatalogue.contentKey,
      publishedVersion: adventureCatalogue.publishedVersion,
      checksum: contentPublications.checksum,
    })
    .from(adventureCatalogue)
    .innerJoin(
      contentPublications,
      and(
        eq(contentPublications.contentKey, adventureCatalogue.contentKey),
        eq(contentPublications.version, adventureCatalogue.publishedVersion),
        eq(contentPublications.status, 'published'),
      ),
    );
}

export async function findPublishedAdventure(
  db: Database,
  adventureId: string,
): Promise<AdventureDetailRow | undefined> {
  const [row] = await publishedDetails(db).where(
    and(eq(adventureCatalogue.id, adventureId), isPublished),
  );
  if (row?.publishedVersion == null) return undefined;
  return { ...row, publishedVersion: row.publishedVersion };
}

/** The local demo is the only default. An explicit list replaces it, including on withdrawal. */
export async function guestCatalogue(
  tx: Transaction,
  checksums?: readonly string[],
): Promise<AdventureDetailRow[]> {
  const allowed =
    checksums === undefined
      ? eq(adventureCatalogue.contentKey, 'colour-hunt')
      : inArray(contentPublications.checksum, [...checksums]);
  const rows = await publishedDetails(tx).where(and(isPublished, allowed));
  return rows.flatMap((row) =>
    row.publishedVersion === null ? [] : [{ ...row, publishedVersion: row.publishedVersion }],
  );
}
