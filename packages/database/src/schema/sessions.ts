import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { childProfiles, users } from './accounts.ts';
import { adventureCatalogue } from './content.ts';
import { KEY_PATTERN, oneOf, OPEN_SESSION_STATUSES, SESSION_STATUSES } from './enums.ts';

const keyPattern = sql.raw(`'${KEY_PATTERN}'`);

/** Largest serialised event metadata accepted, in bytes. Events record what happened, not content. */
export const EVENT_METADATA_MAX_BYTES = 2048;

/**
 * Server-authoritative adventure sessions. `current_node_key` and `state` are server-only and
 * must never be returned to the browser.
 */
export const adventureSessions = pgTable(
  'adventure_sessions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    childProfileId: uuid('child_profile_id').notNull(),
    adventureId: uuid('adventure_id')
      .notNull()
      .references(() => adventureCatalogue.id, { onDelete: 'restrict' }),
    /** The pack version this session is pinned to. New releases never change it. */
    contentVersion: text('content_version').notNull(),
    currentNodeKey: text('current_node_key').notNull(),
    state: jsonb('state').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status', { enum: SESSION_STATUSES }).notNull().default('active'),
    /** Optimistic concurrency token; incremented on every transition. */
    sessionVersion: integer('session_version').notNull().default(1),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    // The child must belong to the same parent as the session.
    foreignKey({
      name: 'adventure_sessions_child_profile_owner_fk',
      columns: [t.childProfileId, t.userId],
      foreignColumns: [childProfiles.id, childProfiles.userId],
    }).onDelete('cascade'),
    // Target of the completions foreign key, so a completion matches its session's child and adventure.
    unique('adventure_sessions_id_child_adventure_key').on(t.id, t.childProfileId, t.adventureId),
    index('adventure_sessions_child_status_idx').on(t.childProfileId, t.status),
    // At most one open (active or paused) session per child per adventure.
    uniqueIndex('adventure_sessions_one_open_key')
      .on(t.childProfileId, t.adventureId)
      .where(oneOf(t.status, OPEN_SESSION_STATUSES)),
    index('adventure_sessions_user_status_idx').on(t.userId, t.status),
    index('adventure_sessions_open_expires_at_idx')
      .on(t.expiresAt)
      .where(oneOf(t.status, OPEN_SESSION_STATUSES)),
    check('adventure_sessions_status', oneOf(t.status, SESSION_STATUSES)),
    check('adventure_sessions_version_positive', sql`${t.sessionVersion} >= 1`),
    check(
      'adventure_sessions_completed_at',
      sql`(${t.status} = 'completed') = (${t.completedAt} IS NOT NULL)`,
    ),
    check('adventure_sessions_state_object', sql`jsonb_typeof(${t.state}) = 'object'`),
    check('adventure_sessions_expires_after_start', sql`${t.expiresAt} > ${t.startedAt}`),
    check(
      'adventure_sessions_current_node_key_length',
      sql`char_length(${t.currentNodeKey}) BETWEEN 1 AND 128`,
    ),
  ],
);

/**
 * Append-only domain events, one per state change. `sequence` equals the session version the
 * event produced. Metadata is small and structured: never raw audio, transcripts or free text.
 */
export const adventureEvents = pgTable(
  'adventure_events',
  {
    id: bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity(),
    sessionId: uuid('session_id')
      .notNull()
      .references(() => adventureSessions.id, { onDelete: 'cascade' }),
    sequence: integer('sequence').notNull(),
    eventType: text('event_type').notNull(),
    /** Client retry key for the command that produced this event; replays return the result. */
    idempotencyKey: text('idempotency_key'),
    /** SHA-256 of the command, so a reused key with a different command is detected. */
    commandHash: text('command_hash'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Also serves lookups of a session's events in order.
    unique('adventure_events_session_sequence_key').on(t.sessionId, t.sequence),
    uniqueIndex('adventure_events_session_idempotency_key')
      .on(t.sessionId, t.idempotencyKey)
      .where(sql`${t.idempotencyKey} IS NOT NULL`),
    check(
      'adventure_events_idempotency_key_format',
      sql`${t.idempotencyKey} IS NULL OR ${t.idempotencyKey} ~ '^[A-Za-z0-9_-]{16,64}$'`,
    ),
    check(
      'adventure_events_command_hash_format',
      sql`(${t.idempotencyKey} IS NULL) = (${t.commandHash} IS NULL) AND (${t.commandHash} IS NULL OR ${t.commandHash} ~ '^[0-9a-f]{64}$')`,
    ),
    check('adventure_events_sequence_positive', sql`${t.sequence} >= 1`),
    check(
      'adventure_events_event_type_format',
      sql`char_length(${t.eventType}) <= 64 AND ${t.eventType} ~ ${keyPattern}`,
    ),
    check('adventure_events_metadata_object', sql`jsonb_typeof(${t.metadata}) = 'object'`),
    check(
      'adventure_events_metadata_size',
      sql`octet_length(${t.metadata}::text) <= ${sql.raw(String(EVENT_METADATA_MAX_BYTES))}`,
    ),
  ],
);

/** One row per completed session. `reward_key` is opaque and decided by the engine, never the client. */
export const adventureCompletions = pgTable(
  'adventure_completions',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    sessionId: uuid('session_id').notNull().unique('adventure_completions_session_id_key'),
    childProfileId: uuid('child_profile_id')
      .notNull()
      .references(() => childProfiles.id, { onDelete: 'cascade' }),
    adventureId: uuid('adventure_id')
      .notNull()
      .references(() => adventureCatalogue.id, { onDelete: 'restrict' }),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
    rewardKey: text('reward_key'),
  },
  (t) => [
    foreignKey({
      name: 'adventure_completions_session_fk',
      columns: [t.sessionId, t.childProfileId, t.adventureId],
      foreignColumns: [
        adventureSessions.id,
        adventureSessions.childProfileId,
        adventureSessions.adventureId,
      ],
    }).onDelete('cascade'),
    index('adventure_completions_child_completed_at_idx').on(t.childProfileId, t.completedAt),
    check(
      'adventure_completions_reward_key_format',
      sql`${t.rewardKey} IS NULL OR (char_length(${t.rewardKey}) <= 64 AND ${t.rewardKey} ~ ${keyPattern})`,
    ),
  ],
);
