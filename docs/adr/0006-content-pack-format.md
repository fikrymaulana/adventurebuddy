# ADR 0006 — Content pack format and versioning

- Status: Accepted
- Date: 2026-12-17

## Context

Phase 4 builds the adventure engine and a public demo pack. `docs/CONTENT-AND-ADVENTURE-ENGINE.md`
fixes the interaction types, the condition vocabulary, the safety metadata, the pre-publication
checks and version pinning. It leaves open the file format, where the schema lives, how loops
are bounded, localisation, media references and what happens to active sessions when a pack is
withdrawn. This ADR settles those so the public engine and the private content pipeline agree.

## Decision

### 1. One compiled JSON document per pack version

- A published pack is a single `pack.json` plus its media files. The SHA-256 of the exact
  `pack.json` bytes is the pack checksum stored in `content_publications.checksum`.
- Published versions are immutable. Any change, even a typo, is a new semantic `version`.
  Sessions stay pinned to the version they started on (already enforced in the database).
- For the MVP the authoring format **is** the runtime format: packs are written as `pack.json`
  and validated. The multi-file layout in the content document (`manifest.json`,
  `scenario/graph.json`, …) stays available to the private repository as an authoring layout
  that compiles to `pack.json`; the public engine only reads `pack.json`.
- `schemaVersion: 1`. The engine refuses packs with a schema version it does not know.

### 2. Where the schemas live

- **Pack schema and validator:** `packages/adventure-engine` (server-only, never imported by the
  web app), so the browser bundle contains no knowledge of the pack structure.
- **Client-facing interaction DTOs and commands:** `packages/contracts`, shared with the web app.
- This differs from the content document, which puts all types in contracts.

### 3. Pack contents

```text
pack.json
├── schemaVersion, contentKey, version, locale(s)
├── manifest       title/summary keys, age bands, minutes, categories, materials,
│                  supervision, setting, parent preview key  (feeds the catalogue)
├── strings        { "<locale>": { "<stringKey>": "text" } }
├── characters     key, display-name key, allowed expressions, portrait asset keys
├── assets         key, kind (image | audio), path, sha256, bytes, alt-text key (types: ADR 0007)
├── variables      name → allowed values (enumerated, no free-form values)
├── startNode
└── nodes          key → one of the seven interaction types
```

- **Text is never inline.** Nodes refer to string keys, so every locale is checked for
  completeness and no prose sits in the graph.
- **Assets** are referenced by key; files use content-hashed paths, not descriptive names. The
  API turns a key into a short-lived URL for the current interaction only.
- **Characters** carry display data only. Personality and authoring notes stay private and
  never appear in a runtime pack.

### 4. Nodes and transitions

- Each node has a `type` (`dialogue`, `choice`, `physical_activity`, `observation`, `question`,
  `reward`, `completion`) and type-specific fields, with size limits (for example 2–4 options
  per choice, at most 200 nodes per pack).
- A transition is either a plain `next` key or an ordered list of guarded transitions ending in
  an `otherwise` branch:
  ```json
  "transitions": [
    { "when": { "choiceEquals": { "node": "pick_colour", "choice": "red" } }, "to": "find_red" },
    { "otherwise": "find_blue" }
  ]
  ```
- **Conditions** (the content document's list, as data only): `choiceEquals`,
  `activityCompleted`, `variableEquals`, `attemptsAtLeast`, `flagSet`, plus `all`, `any` and
  `not`, nested at most 3 deep. **Effects** on entering a node: `setVariable` (to a declared
  value) and `setFlag`. Nothing is evaluated as code.
- **Loops:** the graph must be acyclic, except for a `question` node retrying itself. Each such
  question declares `maxAttempts` (1–3) and always moves on after the last attempt, with no
  penalty. This makes accidental endless loops impossible to publish.

### 5. Safety is part of the schema

- Every `physical_activity` and `observation` node must declare: age bands, supervision level,
  setting, materials, physical intensity (`calm` | `light` | `active`), hazards from a fixed
  list plus a parent note key, a stop instruction key, a required `skipTo` node, and an optional
  accessibility alternative key. A pack missing any of these fails validation.
- The engine always accepts `pause`, `resume` and `stop`, whatever the content says, so a child
  or parent can always leave.
- Editorial and safety approval is recorded on the publication (an `approved_by` column on
  `content_publications`, added in Phase 7), not inside the pack.

### 6. Commands the client may send

`continue`, `choice_selected {choiceKey}`, `answer_selected {answerKey}`,
`activity_completed {activityKey}`, `activity_skipped {activityKey}`, `observation_done`,
`pause`, `resume`, `stop`, each with `expectedSessionVersion` and `idempotencyKey`. The engine
checks the key against the current node; node keys, rewards and scores are never accepted.

### 7. Validation (`pnpm content:validate <path>`)

Runs the pre-publication checks from the content document that a machine can do: schema, node
and transition references, unreachable nodes, dead ends (every path reaches `completion`),
loop rule, missing or unreferenced assets and asset checksums, safety metadata, a renderer for
every interaction type, string completeness in every locale, and simulated playthroughs of
every branch. Editorial approval stays a human step.

### 8. Public demo pack

`examples/demo-content/<content-key>/pack.json`, written from scratch for this repository with a
generic placeholder guide character and no media at first (text and touch only; audio is
optional by design). It covers every interaction type in a short indoor activity with an adult
nearby. Its wording goes through review in the pull request like any other content.

## Owner decisions (approved 2026-12-17)

1. A single compiled `pack.json` per version; no separate authoring format for the MVP.
2. Pack schema in the server-only engine package, not `packages/contracts`.
3. Acyclic graphs; bounded question retries are the only repetition.
4. English only at launch; the string-key format is ready for more locales.
5. A pack withdrawn for safety ends its active sessions immediately with a calm message.
6. Demo pack: a short indoor colour hunt at home with an adult nearby.
