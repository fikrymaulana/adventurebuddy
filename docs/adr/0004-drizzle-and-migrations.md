# ADR 0004 — Drizzle ORM and migrations

- Status: Accepted
- Date: 2026-12-17

## Context

ADR 0002 deferred the Drizzle version to Phase 2. Phase 2 adds the first tables: parent accounts,
child profiles, catalogue metadata, content publications, sessions, events and completions.

## Decision

- **drizzle-orm 0.45.4** (current stable) at runtime, **drizzle-kit 0.31.11** as a dev dependency
  for generating migrations. The 1.0 line is still a release candidate; revisit when it is stable.
- The schema lives in `packages/database/src/schema/`. `pnpm db:generate` writes SQL migrations to
  `packages/database/migrations/`, which are committed and reviewed like code. They are not
  reformatted (`.prettierignore`).
- `pnpm db:migrate` applies pending migrations to `DATABASE_URL` with Drizzle's migrator. The API
  never migrates on start-up. Destructive migrations need explicit owner approval (CLAUDE.md).
- **Constrained values are `text` plus a CHECK constraint**, not PostgreSQL enum types, so values
  can be added or retired by an ordinary migration. Lists shared with the API contracts are kept
  identical by a unit test.
- **Primary keys are UUIDv7** from PostgreSQL 18's `uuidv7()`: time-ordered, not guessable from
  neighbouring IDs. Events use a bigint identity and a per-session `sequence`.
- **Ownership is enforced twice**: repository queries are scoped by `user_id`, and a composite
  foreign key `(child_profile_id, user_id) → child_profiles (id, user_id)` stops a session from
  ever linking one parent to another parent's child.
- **Optimistic concurrency**: a transition updates a session only when `session_version` matches
  the expected value, then increments it; the event and any completion are written in the same
  transaction, with the event `sequence` equal to the new version.
- **Deletion**: users and child profiles are soft-deleted (`deleted_at`) and their open sessions
  abandoned; sessions, events and completions cascade when a purge job later hard-deletes the
  parent rows. The purge job and retention periods await the privacy/retention policy.
- esbuild (a drizzle-kit dependency) is denied its install script in `pnpm-workspace.yaml`; it
  uses its platform package binary.

## Consequences

- Integration tests rebuild the `_test` database from empty and apply every migration once per
  run, so a migration that does not apply cleanly fails CI.
- Repositories return plain objects; the API maps them to contract DTOs. Server-only session
  fields (`current_node_key`, `state`) exist only in `SessionRecord`.
- Moving to Drizzle 1.0 later may need a migration-folder format change; check its upgrade notes.
