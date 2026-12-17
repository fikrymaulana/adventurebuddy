import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  ADVENTURE_SETTINGS,
  AGE_BANDS,
  allOf,
  CATALOGUE_STATUSES,
  KEY_PATTERN,
  oneOf,
  PUBLICATION_STATUSES,
  SUPERVISION_LEVELS,
} from './enums.ts';

const keyPattern = sql.raw(`'${KEY_PATTERN}'`);

/**
 * One row per published (or withdrawn) version of a content pack. The pack itself lives in
 * private storage; this table only records that a version exists, its checksum and status.
 */
export const contentPublications = pgTable(
  'content_publications',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    contentKey: text('content_key').notNull(),
    version: text('version').notNull(),
    status: text('status', { enum: PUBLICATION_STATUSES }).notNull().default('draft'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    /** SHA-256 of the compiled runtime pack, lower-case hex. */
    checksum: text('checksum').notNull(),
    /** Operator identifier from the publishing pipeline. Not a parent account. */
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('content_publications_content_key_version_key').on(t.contentKey, t.version),
    check('content_publications_content_key_format', sql`${t.contentKey} ~ ${keyPattern}`),
    check('content_publications_version_semver', sql`${t.version} ~ '^[0-9]+\\.[0-9]+\\.[0-9]+$'`),
    check('content_publications_status', oneOf(t.status, PUBLICATION_STATUSES)),
    check(
      'content_publications_published_at',
      sql`${t.status} = 'draft' OR ${t.publishedAt} IS NOT NULL`,
    ),
    check('content_publications_checksum_sha256', sql`${t.checksum} ~ '^[0-9a-f]{64}$'`),
    check(
      'content_publications_created_by_present',
      sql`char_length(${t.createdBy}) BETWEEN 1 AND 200`,
    ),
  ],
);

/**
 * Display metadata for the parent catalogue. Never holds the scenario graph, node keys, dialogue
 * or asset manifests (enforced by `schema.test.ts`).
 */
export const adventureCatalogue = pgTable(
  'adventure_catalogue',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    contentKey: text('content_key').notNull().unique('adventure_catalogue_content_key_key'),
    /** The version new sessions start on. Null until the first publication. */
    publishedVersion: text('published_version'),
    status: text('status', { enum: CATALOGUE_STATUSES }).notNull().default('draft'),
    title: text('title').notNull(),
    summary: text('summary').notNull(),
    parentPreview: text('parent_preview').notNull(),
    ageBands: text('age_bands', { enum: AGE_BANDS }).array().notNull(),
    estimatedMinutes: integer('estimated_minutes').notNull(),
    activityCategories: text('activity_categories')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    supervisionLevel: text('supervision_level', { enum: SUPERVISION_LEVELS }).notNull(),
    setting: text('setting', { enum: ADVENTURE_SETTINGS }).notNull(),
    requiredMaterials: text('required_materials')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    // The published version must be a recorded publication of the same pack.
    foreignKey({
      name: 'adventure_catalogue_publication_fk',
      columns: [t.contentKey, t.publishedVersion],
      foreignColumns: [contentPublications.contentKey, contentPublications.version],
    }).onDelete('restrict'),
    index('adventure_catalogue_status_idx').on(t.status),
    check('adventure_catalogue_content_key_format', sql`${t.contentKey} ~ ${keyPattern}`),
    check('adventure_catalogue_status', oneOf(t.status, CATALOGUE_STATUSES)),
    check(
      'adventure_catalogue_published_version',
      sql`${t.status} = 'draft' OR ${t.publishedVersion} IS NOT NULL`,
    ),
    check('adventure_catalogue_title_length', sql`char_length(${t.title}) BETWEEN 1 AND 120`),
    check('adventure_catalogue_summary_length', sql`char_length(${t.summary}) BETWEEN 1 AND 500`),
    check(
      'adventure_catalogue_parent_preview_length',
      sql`char_length(${t.parentPreview}) BETWEEN 1 AND 2000`,
    ),
    check(
      'adventure_catalogue_age_bands',
      sql`cardinality(${t.ageBands}) >= 1 AND ${allOf(t.ageBands, AGE_BANDS)}`,
    ),
    check('adventure_catalogue_estimated_minutes', sql`${t.estimatedMinutes} BETWEEN 1 AND 240`),
    check(
      'adventure_catalogue_activity_categories',
      sql`cardinality(${t.activityCategories}) <= 10`,
    ),
    check('adventure_catalogue_supervision_level', oneOf(t.supervisionLevel, SUPERVISION_LEVELS)),
    check('adventure_catalogue_setting', oneOf(t.setting, ADVENTURE_SETTINGS)),
    check('adventure_catalogue_required_materials', sql`cardinality(${t.requiredMaterials}) <= 20`),
  ],
);
