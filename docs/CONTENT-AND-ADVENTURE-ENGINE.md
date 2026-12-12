# Content System and Adventure Engine

## 1. Separation principle

The public application defines how an adventure runs. Private content defines what it says, depicts, and asks a child to do.

### Public repository
- Scenario schema and validation.
- Deterministic engine.
- Generic interaction components.
- Content-provider interface.
- Independently authored demo content.

### Private repository
- Original storylines and dialogue.
- Character personalities and proprietary character definitions.
- Production scenario graphs and unreleased branches.
- Original illustrations, Lottie animations, audio, and sound effects.
- Internal editorial notes and source masters.

Never copy private material into public tests, screenshots, fixtures, docs, source maps, logs, or CI artifacts.

## 2. Pack structure

```text
pack/
├── manifest.json
├── scenario/
│   ├── graph.json
│   └── conditions.json
├── characters/
│   └── definitions.json
└── media/
    └── asset-index.json
```

Private authoring files may be richer than the runtime format. Compile to a normalized runtime format and validate before publication.

## 3. Manifest metadata
- Stable `contentKey`.
- Semantic content `version`.
- Display metadata.
- Supported age bands.
- Estimated duration.
- Activity categories.
- Required materials.
- Supervision level.
- Indoor/outdoor designation.
- Locale/language.
- Start node key.
- Schema version and checksum.

Do not put secrets in manifests or expose private manifests to the browser.

## 4. Interaction types
- `dialogue`: short character message, visible text fallback, replay.
- `choice`: small set of child-friendly choices; submit choice key only.
- `physical_activity`: real-world task with instructions, supervision, stop conditions, completion method.
- `observation`: safe observation without requiring location/camera.
- `question`: simple, forgiving question; no punitive scoring.
- `reward`: positive acknowledgement, not purchasable.
- `completion`: end state and concise celebration.

Each DTO contains only the fields needed to render the current interaction.

## 5. Engine contract

```ts
interface AdventureEngine {
  initialize(input: InitializeInput): EngineResult;
  getCurrentInteraction(input: CurrentInteractionInput): InteractionDto;
  applyCommand(input: ApplyCommandInput): EngineResult;
}
```

Types and Zod schemas belong in the public contracts package.

`applyCommand` must:
- Verify command is valid for current node.
- Evaluate server-side conditions.
- Apply state changes.
- Resolve next node.
- Emit domain events.
- Return the next interaction DTO.
- Return typed errors for invalid/stale commands.

No direct dependency on web framework, database, or object storage.

## 6. Client command model

The client submits intent, not engine internals:

```json
{
  "command": "choice_selected",
  "choiceKey": "option_a",
  "expectedSessionVersion": 4,
  "idempotencyKey": "unique-request-key"
}
```

For activity completion:

```json
{
  "command": "activity_completed",
  "activityKey": "activity_1",
  "expectedSessionVersion": 5,
  "idempotencyKey": "unique-request-key"
}
```

The server validates command and key against the active node. Never trust client-provided node keys, rewards, scores, or transitions.

## 7. Example client DTO

```json
{
  "sessionId": "opaque-session-id",
  "sessionVersion": 5,
  "interaction": {
    "type": "dialogue",
    "character": {
      "displayName": "Adventure Guide",
      "expression": "happy"
    },
    "message": {
      "text": "Your next mission is ready!",
      "audio": {
        "url": "short-lived-media-url"
      }
    },
    "actions": [
      {
        "key": "continue",
        "label": "Let's go!",
        "kind": "primary"
      }
    ]
  }
}
```

Illustrative only; use original public demo wording and assets in fixtures.

## 8. Branching and conditions
Use a constrained declarative condition vocabulary:
- Choice equals declared key.
- Prior activity completed.
- Session variable has an allowed value.
- Bounded attempt counter condition.
- Content-defined boolean flag.

Never execute JavaScript, `eval`, scripts, dynamic imports, or arbitrary expressions from content files.

## 9. Versioning and withdrawal
Pin each session to an immutable content version. New releases must not mutate active sessions.

If content is withdrawn for safety:
- Block new sessions immediately.
- Decide whether active sessions terminate or safely migrate.
- Return a calm, clear message.
- Record an operator audit event.

## 10. Validation pipeline
Before publication:
1. Validate schema.
2. Verify node references and transitions.
3. Detect unreachable nodes.
4. Detect missing assets.
5. Detect accidental dead ends and unbounded loops.
6. Require safety metadata for every activity.
7. Verify every interaction type has a renderer.
8. Verify localization completeness.
9. Run scenario simulations.
10. Obtain editorial and safety approval.
11. Produce immutable artifact and checksum.

## 11. Private content loading
Development:
- Mount private content outside public repo.
- Add mount path to `.gitignore`.
- Load through content-provider interface.

Production:
- Load from private storage using server credentials.
- Restrict access to API service identity.
- Cache compiled content server-side if appropriate.
- Keep bucket private.
- Deliver only needed media through short-lived scoped URLs or proxy.

Server-side delivery reduces bulk extraction but cannot prevent copying of content already displayed or played on a user's device.
