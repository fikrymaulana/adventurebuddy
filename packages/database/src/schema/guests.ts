import { index, jsonb, pgTable, text, timestamp } from 'drizzle-orm/pg-core';

// One replaceable session, never linked to a parent, profile or completion history.
export const guestSessions = pgTable(
  'guest_sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    snapshot: jsonb('snapshot').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('guest_expiry_idx').on(t.expiresAt)],
);
