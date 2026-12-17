import { sql } from 'drizzle-orm';
import {
  check,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import { AGE_BANDS, oneOf } from './enums.ts';

export const NICKNAME_MAX_LENGTH = 30;

/** Shape of `child_profiles.preferences`; validated by the API contract before it is stored. */
export interface ChildPreferencesRow {
  reducedMotion?: boolean | undefined;
  voiceEnabled?: boolean | undefined;
}

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

/**
 * Parent accounts. Emails are stored normalised (trimmed, lower case). Soft-deleted rows keep
 * their email until a purge job removes them; the unique index only covers active accounts so
 * the address can be registered again.
 */
export const users = pgTable(
  'users',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    email: text('email').notNull(),
    passwordHash: text('password_hash').notNull(),
    ...timestamps,
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('users_email_active_key')
      .on(t.email)
      .where(sql`${t.deletedAt} IS NULL`),
    check(
      'users_email_normalised',
      sql`char_length(${t.email}) BETWEEN 3 AND 254 AND ${t.email} = lower(btrim(${t.email}))`,
    ),
    check('users_password_hash_present', sql`char_length(${t.passwordHash}) > 0`),
  ],
);

/** Child profiles: a nickname and a broad age band only. No birth date, photo or location. */
export const childProfiles = pgTable(
  'child_profiles',
  {
    id: uuid('id')
      .primaryKey()
      .default(sql`uuidv7()`),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    nickname: text('nickname').notNull(),
    ageBand: text('age_band', { enum: AGE_BANDS }).notNull(),
    preferences: jsonb('preferences').$type<ChildPreferencesRow>().notNull().default({}),
    ...timestamps,
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
  },
  (t) => [
    // Target of the composite foreign key that ties a session's child to the session's parent.
    unique('child_profiles_id_user_id_key').on(t.id, t.userId),
    index('child_profiles_user_id_active_idx')
      .on(t.userId)
      .where(sql`${t.deletedAt} IS NULL`),
    check(
      'child_profiles_nickname_length',
      sql`char_length(${t.nickname}) BETWEEN 1 AND ${sql.raw(String(NICKNAME_MAX_LENGTH))} AND ${t.nickname} = btrim(${t.nickname})`,
    ),
    check('child_profiles_age_band', oneOf(t.ageBand, AGE_BANDS)),
    check('child_profiles_preferences_object', sql`jsonb_typeof(${t.preferences}) = 'object'`),
  ],
);
