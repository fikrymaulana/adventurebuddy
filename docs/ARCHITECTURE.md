# Architecture — Adventure Buddy 2.0

## 1. Proposed stack

| Area | Recommendation |
|---|---|
| Frontend | React + TypeScript + Vite |
| PWA | Web App Manifest + service worker |
| Backend | Node.js + TypeScript |
| HTTP framework | Fastify |
| API contract | REST + OpenAPI |
| Database | PostgreSQL |
| ORM/migrations | Drizzle ORM |
| Validation | Zod |
| Styling | Tailwind CSS |
| Animation | Lottie |
| Testing | Vitest + Playwright |
| Local environment | Docker Compose |
| Private media | S3-compatible private object storage |
| Deployment | Containers |

Fastify is the proposed default for a new TypeScript backend. Express is a valid alternative, but choose one and document the decision. Start with a modular monolith, not microservices.

## 2. System context

```mermaid
flowchart TB
  Parent[Parent / Caregiver]
  Child[Child]
  PWA[Adventure Buddy PWA]
  API[Core API]
  DB[(PostgreSQL)]
  Engine[Adventure Engine]
  Provider[Private Content Provider]
  Store[(Private Object Storage)]
  Media[Media Delivery]

  Parent --> PWA
  Child --> PWA
  PWA --> API
  API --> DB
  API --> Engine
  Engine --> Provider
  Provider --> Store
  API --> Media
  PWA --> Media
```

The browser is an untrusted presentation client. It does not own authoritative scenario state and never receives the full private scenario graph.

## 3. Logical components

### Web app
- Parent authentication/dashboard.
- Child profile selection.
- Adventure catalogue and preview.
- Child interaction renderer.
- Audio playback and animation.
- PWA installability and offline shell.
- Session recovery UI.

### Core API
- Authentication and authorization.
- Parent/child profile management.
- Catalogue metadata.
- Session lifecycle.
- Command validation.
- Progress/reward persistence.
- Content access mediation.
- Operational audit events.

### Adventure engine
A deterministic service/library that:
- Loads a pack through a provider interface.
- Resolves current node.
- Evaluates constrained conditions.
- Validates commands/transitions.
- Produces a client-safe interaction DTO.
- Updates session state and emits domain events.

It must not depend directly on HTTP, Drizzle, PostgreSQL, or S3.

### Content provider
Loads private versioned packs. Development can use a local ignored directory; production uses private storage and server credentials.

### Media delivery
- Private bucket, never public.
- Short-lived, scoped media access or controlled proxy.
- No bucket credentials in browser.
- No complete private asset manifest delivered to client.
- Assume any asset delivered to a browser can be copied.

## 4. Public monorepo

```text
adventure-buddy/
├── apps/
│   ├── web/
│   └── api/
├── packages/
│   ├── contracts/
│   ├── adventure-engine/
│   ├── content-provider/
│   ├── database/
│   ├── config/
│   └── test-fixtures/
├── examples/
│   └── demo-content/
├── docs/
├── scripts/
├── infra/docker/
├── .github/workflows/
├── .env.example
├── .gitignore
├── AGENTS.md
├── CLAUDE.md
├── LICENSE
├── README.md
├── package.json
└── pnpm-workspace.yaml
```

Private repository is separate:

```text
adventure-buddy-content/  # PRIVATE
├── packs/
├── characters/
├── media/
│   ├── images/
│   ├── lottie/
│   ├── audio/
│   └── sound-effects/
├── schemas/
├── validation/
└── release-manifests/
```

Avoid a public Git submodule reference to the private repository. Use an ignored local mount for development and a separately authenticated content deployment pipeline.

## 5. Runtime flows

### Start session
1. Parent-authenticated client selects child and adventure.
2. API verifies ownership, availability, and access.
3. Engine loads the published pack version.
4. Engine initializes state at the start node.
5. API stores session and initial event transactionally.
6. API returns session ID, version, and initial interaction DTO.

### Submit command
1. Client sends an intent/command, never a target node ID.
2. API verifies session ownership, status, expected version.
3. Engine validates command against current node.
4. Engine evaluates conditions and computes next state.
5. API persists state/event in one transaction.
6. API returns the next interaction DTO.

Use optimistic concurrency (`session_version`) and idempotency keys.

### Resume
1. Client requests session.
2. API verifies ownership, status, expiry, and pinned content version.
3. Engine resolves current interaction from server state.
4. API returns current interaction only.

### Guest play

Guest play uses a separate HttpOnly cookie and a single replaceable PostgreSQL snapshot.
No user or profile is created. The player ID in the session DTO is a random placeholder.
The server stores a hashed token, the current engine state, a capped completion counter and
up to 32 command receipts. The browser never receives the graph. Clearing the cookie or expiry
resets the trial. Expired rows are pruned as new guest devices start. No history is imported.

GET /api/v1/guest returns the current guest view or null. POST to the same endpoint starts
an adventure chosen by the server under a row lock. GUEST_PACK_CHECKSUMS is a server-only
allowlist of reviewed pack hashes. When unset, only the public all-ages text demo is eligible.
Filter published versions by the selected age band (default 4–5), exclude the last ID if multiple
candidates remain and sample uniformly. Validate the age band on every activity in the selected pack.
Replacing an open adventure requires its current ID. Media URLs are scoped to the guest cookie,
session and current interaction. Byte ranges are supported and responses are private, no-store.
POST /api/v1/guest/:sessionId/commands applies a versioned command under a row lock.
Withdrawal or a changed publication checksum prevents resuming the old state.
GET /api/v1/children/:childId/history requires an authenticated owner and returns completion
titles and dates for that profile only.

## 6. API outline

### Auth
- `POST /api/v1/auth/register`
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `POST /api/v1/auth/refresh`
- `POST /api/v1/auth/password/forgot`

### Profiles
- `GET /api/v1/children`
- `POST /api/v1/children`
- `GET /api/v1/children/:childId`
- `PATCH /api/v1/children/:childId`
- `DELETE /api/v1/children/:childId`

### Catalogue
- `GET /api/v1/adventures`
- `GET /api/v1/adventures/:adventureId`
Return display metadata and parent preview, never the scenario graph.

### Sessions
- `POST /api/v1/adventure-sessions`
- `GET /api/v1/adventure-sessions/:sessionId`
- `POST /api/v1/adventure-sessions/:sessionId/commands`
- `POST /api/v1/adventure-sessions/:sessionId/pause`
- `POST /api/v1/adventure-sessions/:sessionId/abandon`

Behaviour (Phase 5):
- Every response is a session view: session metadata plus the current step only. `step` is null
  once a session is abandoned or expired.
- A child has at most one open session per adventure. Starting again returns that session
  (`200`) instead of creating one (`201`); it resumes on the version it was pinned to.
- Commands carry `expectedSessionVersion` and an `idempotencyKey`. A retry with the same key and
  command returns the current view without applying it again; the same key with a different
  command is `422 idempotency_key_reused`; a stale version is `409 session_conflict` with the
  current view in `current`. Commands that do not fit the step are `422 invalid_command`.
- Unfinished sessions expire 24 hours after their last step. Withdrawing a content version ends
  the open sessions pinned to it the next time they are read.
- `pause` and `abandon` need no version and can be repeated safely.

### Progress
- `GET /api/v1/children/:childId/progress`
- `GET /api/v1/children/:childId/completions`

Do not accept arbitrary `nextNodeId`, reward values, or scores from the client.

## 7. Data model (initial proposal)

### `users`
`id`, `email`, `password_hash` or identity subject, timestamps, `deleted_at`.

### `child_profiles`
`id`, `user_id`, `nickname`, `age_band`, limited non-sensitive `preferences` JSONB, timestamps, `deleted_at`.

### `adventure_catalogue`
`id`, `content_key`, `published_version`, `title`, `summary`, `age_bands`, `estimated_minutes`, `activity_categories`, `status`, timestamps. Metadata only.

### `adventure_sessions`
`id`, `user_id`, `child_profile_id`, `adventure_id`, `content_version`, `current_node_key` (server-only), `state` JSONB (server-only), `status`, `session_version`, `started_at`, `last_activity_at`, `completed_at`, `expires_at`.

### `adventure_events`
`id`, `session_id`, `sequence`, `event_type`, safe/minimal `metadata` JSONB, `created_at`. Avoid raw audio, transcripts, or unnecessary free text.

### `adventure_completions`
`id`, `session_id`, `child_profile_id`, `adventure_id`, `completed_at`, opaque `reward_key`.

### `content_publications`
`id`, `content_key`, `version`, `status`, `published_at`, `checksum`, `created_by`.

Use migrations. Add indexes and retention rules based on actual query patterns and privacy requirements.

## 8. PWA/offline policy
Decided in [ADR 0008](adr/0008-pwa-caching-boundaries.md). The service worker (`apps/web/src/sw/`)
caches only the build's own shell files, listed at build time, and never handles `/api/`.
- Cache app shell, icons, fonts, and public demo assets.
- Do not cache authenticated API responses or private scenario payloads by default.
- Do not cache private audio by default in MVP.
- Show offline status and retry/pause guidance.
- Preserve last confirmed server state.
- Do not optimistically advance scenario state offline.
- After reconnecting, re-read the session and resend a lost command once, with the same
  idempotency key; never queue commands.
- New versions activate only from the parent area or on the next launch, never mid-adventure.

## 9. Deployment topology
- TLS reverse proxy.
- Static web hosting or web container.
- API container.
- PostgreSQL with backups and tested restore.
- Private object storage.
- Secret manager/deployment secrets.
- Error monitoring and health checks.
- Separate dev/staging/prod credentials, databases, and content buckets.

## 10. Architecture decision records
Create ADRs for:
- Fastify vs Express.
- Authentication/session strategy.
- Content format/versioning.
- Private media delivery.
- PWA caching boundaries.
- Hosting and object storage provider.
