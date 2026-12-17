# ADR 0007 — Private content storage and media delivery

- Status: Accepted (provisional: to be revisited with the hosting ADR)
- Date: 2026-12-17

## Context

Phase 7 connects proprietary content without letting it reach the public repository, public
builds, or more of the browser than the current step needs. Today the API reads packs from one
directory (`CONTENT_ROOT`, default the public demo), holds one version per pack, and has no way
to serve media: the step DTO already carries media URLs, but nothing answers them.

The architecture and security documents fix the boundaries: a private bucket that is never
public, short-lived and narrowly scoped media access (or a controlled proxy), no storage
credentials or full asset manifest in the browser, no caching of private audio by default, and
an ignored local mount for development. They leave open how packs are laid out and loaded, how
media is authorised and served, how publishing reaches the database, and which file types are
allowed. The hosting and object storage provider is a separate, later ADR; this one stays
provider-neutral.

## Decision

### 1. One storage layout everywhere

```text
<root or bucket prefix>/
└── <contentKey>/
    └── <version>/            immutable once published
        ├── pack.json         checksum recorded in content_publications
        └── media/<sha256>.<ext>
```

- The same layout is used by a local directory (development) and object storage (staging and
  production), so both providers share all checks.
- Every version keeps its own directory, so sessions pinned to an older version can still be
  resumed (ADR 0006).
- Media file names are content hashes, so URLs do not reveal descriptive names.
- The public demo keeps its current flat layout (`examples/demo-content/<contentKey>/pack.json`),
  which is still accepted when its version matches.

### 2. Content providers behind the existing interface

- `ContentProvider` gains one method alongside `loadPack`: `openMedia(contentKey, version, path)`.
  It returns a byte stream, its size and its content type, and supports byte ranges.
  The engine still knows nothing about storage.
- **Directory provider** (development, tests): `CONTENT_SOURCE=directory`, `CONTENT_ROOT` set to
  a folder outside the repository. The existing `.private-content/` ignore rule stays as a safety
  net.
- **Object storage provider** (staging, production): `CONTENT_SOURCE=s3` with `CONTENT_BUCKET`,
  `CONTENT_PREFIX`, `S3_ENDPOINT` and `S3_REGION`.
  - Credentials come from the platform's standard mechanism (role or environment), never from
    config files.
  - It speaks the S3 API, which every likely provider offers.
- Every loaded `pack.json` is checked against the published checksum and fully validated before
  use.
- Validated packs are cached in memory, bounded (for example 50 versions) and evicting the
  least recently used. Media is streamed, not cached in memory.

### 3. Media goes through the API, scoped to the current step

```text
GET /api/v1/adventure-sessions/:sessionId/media/<sha256>.<ext>
```

- The step DTO carries these URLs, never bucket URLs or asset keys.
- Before streaming, the server checks four things:
  1. the signed-in parent owns the session;
  2. the child profile is not deleted;
  3. the session's content version is not withdrawn;
  4. the file is referenced by the session's **current step**, which covers the step image,
     audio, character portrait and option images.
- Anything else gets `404`.
- Responses carry `Cache-Control: private, no-store`, an exact `Content-Type`,
  `X-Content-Type-Options: nosniff` and the API's strict CSP.
- Byte ranges are supported, because Safari needs them to play audio.
- Why a proxy rather than presigned bucket URLs:
  - the scope check is exact (this step's files, for this parent);
  - it works the same with a local directory and object storage;
  - it needs no bucket CORS or public endpoint;
  - it keeps cache headers under our control.
- The cost is API bandwidth. Media files are capped at 5 MB each (ADR 0006), and a CDN in front
  of short-lived signed URLs can replace the proxy later without changing the DTO.
- Anything delivered to a browser can still be copied (ARCHITECTURE §3). This limits bulk
  extraction; it does not prevent copying.

### 4. Allowed media types for the MVP

- **Images:** `png`, `webp`.
- **Audio:** `mp3`.
- `svg` (it can carry scripts) and `json` (Lottie, which has no renderer yet) are removed from
  the allowed extensions until there is a sanitiser and a renderer.
- No published pack uses them, so `schemaVersion` stays 1.
- The validator also checks each file's leading bytes against its declared type.

### 5. Publishing and withdrawal stay operator tools

- The private repository's pipeline validates a pack (`content:validate`), uploads it once to
  its version directory, then records it with `pnpm content:publish`.
  - That command reads from the configured provider and runs with database credentials held
    only by the pipeline.
  - Uploads never overwrite: an existing version directory is an error.
- `pnpm content:withdraw <contentKey> <version>` records a withdrawal. Open sessions end on
  their next request, as already implemented.
- There is no admin HTTP API in the MVP.

### 6. Least-privilege storage access

- The API's identity may only **read objects** under the content prefix: no listing, no writes.
- The publishing identity may only write new objects.
- Development, staging and production have separate buckets and credentials (ARCHITECTURE §9).

### 7. Tests that prove nothing leaks

- **API:** walk every path of the demo pack over HTTP. Assert that every response contains only
  its own step's text, no node keys, no correct answers, and only media URLs for its own step.
- **Media:** test each of the four authorisation checks, `404` for files from other steps, other
  sessions and other parents, path traversal attempts, and range requests.
- **Build:** CI builds the web app and fails if any string from the packs under `CONTENT_ROOT`
  appears in `apps/web/dist`. The private repository runs the same check against its own packs.
- **Public repository:** CI runs with no private access at all; everything uses the demo pack.

## Consequences

- One code path serves development and production content; only the byte source differs.
- Each session pins its exact pack. Old versions must stay in storage while any session can
  resume them, which is at least 24 hours after their last step.
- Media requests cost an ownership and step lookup each. That is acceptable at MVP scale and can
  be cached per session if needed.
- An S3 client library is needed (dependency to be justified in the Phase 7 change).

## Owner decisions (accepted 2026-12-17, provisionally)

The owner accepted all four recommendations for now, to be revisited alongside the hosting and
object storage ADR:

1. Media is served through the API proxy, scoped to the current step.
2. MVP media types are `png`, `webp` and `mp3`; `svg` and Lottie `json` are dropped.
3. The S3 adapter is built in Phase 7 with the official AWS SDK v3 S3 client, tested against a
   stubbed endpoint, and verified against the real provider once one is chosen.
4. Publishing and withdrawal are operator CLI commands run by the private pipeline; there is no
   admin API.
