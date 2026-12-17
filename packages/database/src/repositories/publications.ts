import { and, eq, sql } from 'drizzle-orm';
import type { Database } from '../client.ts';
import { adventureCatalogue, contentPublications } from '../schema/content.ts';
import type { ADVENTURE_SETTINGS, AGE_BANDS, SUPERVISION_LEVELS } from '../schema/enums.ts';

export interface CatalogueMetadata {
  title: string;
  summary: string;
  parentPreview: string;
  ageBands: (typeof AGE_BANDS)[number][];
  estimatedMinutes: number;
  activityCategories: string[];
  supervisionLevel: (typeof SUPERVISION_LEVELS)[number];
  setting: (typeof ADVENTURE_SETTINGS)[number];
  requiredMaterials: string[];
}

export class PublicationConflictError extends Error {
  override readonly name = 'PublicationConflictError';
}

/**
 * Records a validated pack version as published and points the catalogue entry at it, in one
 * transaction. Versions are immutable: republishing the same version with a different checksum
 * fails. Republishing an identical version is a no-op apart from refreshing the catalogue.
 */
export async function publishContentVersion(
  db: Database,
  input: {
    contentKey: string;
    version: string;
    checksum: string;
    createdBy: string;
    catalogue: CatalogueMetadata;
  },
): Promise<{ adventureId: string }> {
  return db.transaction(async (tx) => {
    await tx
      .insert(contentPublications)
      .values({
        contentKey: input.contentKey,
        version: input.version,
        checksum: input.checksum,
        createdBy: input.createdBy,
        status: 'published',
        publishedAt: sql`now()`,
      })
      .onConflictDoNothing();
    const [publication] = await tx
      .select({ checksum: contentPublications.checksum, status: contentPublications.status })
      .from(contentPublications)
      .where(
        and(
          eq(contentPublications.contentKey, input.contentKey),
          eq(contentPublications.version, input.version),
        ),
      );
    if (publication?.checksum !== input.checksum) {
      throw new PublicationConflictError(
        `${input.contentKey}@${input.version} is already published with different content; bump the version`,
      );
    }
    if (publication.status === 'withdrawn') {
      throw new PublicationConflictError(`${input.contentKey}@${input.version} was withdrawn`);
    }

    const values = {
      ...input.catalogue,
      publishedVersion: input.version,
      status: 'published' as const,
    };
    const [entry] = await tx
      .insert(adventureCatalogue)
      .values({ contentKey: input.contentKey, ...values })
      .onConflictDoUpdate({ target: adventureCatalogue.contentKey, set: values })
      .returning({ id: adventureCatalogue.id });
    if (!entry) throw new Error('catalogue upsert returned no row');
    return { adventureId: entry.id };
  });
}

/**
 * Withdraws one version. New sessions can no longer start on it; open sessions pinned to it end
 * the next time they are read or receive a command (ADR 0006: withdrawal ends sessions).
 */
export async function withdrawContentVersion(
  db: Database,
  input: { contentKey: string; version: string },
): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [publication] = await tx
      .update(contentPublications)
      .set({ status: 'withdrawn' })
      .where(
        and(
          eq(contentPublications.contentKey, input.contentKey),
          eq(contentPublications.version, input.version),
        ),
      )
      .returning({ id: contentPublications.id });
    if (!publication) return false;
    await tx
      .update(adventureCatalogue)
      .set({ status: 'withdrawn' })
      .where(
        and(
          eq(adventureCatalogue.contentKey, input.contentKey),
          eq(adventureCatalogue.publishedVersion, input.version),
        ),
      );
    return true;
  });
}
