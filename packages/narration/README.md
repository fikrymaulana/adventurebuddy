# @adventure-buddy/narration

Generates narration recordings for content packs while authoring ([ADR 0010](../../docs/adr/0010-narration-audio-generation.md)).
It is operator tooling: the API, the adventure engine and the web app never import it, and a
lint rule enforces that.

## Generate a pack's narration

```bash
pnpm narration:generate <pack-directory>
```

| Option                  | Default                                             |
| ----------------------- | --------------------------------------------------- |
| `--config <file>`       | `narration.config.json` beside the pack directory   |
| `--lock <file>`         | `<contentKey>.narration.lock.json` beside the pack  |
| `--locale en`           | `en`, the only locale for now                       |
| `--post-process ffmpeg` | `passthrough` skips ffmpeg and the automatic checks |

It needs [ffmpeg](https://ffmpeg.org/) on the `PATH`, or its path in `NARRATION_FFMPEG`.

Each run:

1. reads and fully validates the pack;
2. makes one line per node, in the same words the device voice would say;
3. reuses lines whose text, voice, engine version and post-processing are unchanged;
4. synthesises the rest, then trims, normalises to −16 LUFS and encodes mono 44.1 kHz mp3;
5. runs the automatic checks: length for the number of words, pauses, level and clipping;
6. writes the media, then `pack.json`, then the lock file.

A failed run leaves `pack.json` as it was. Every new line is `generated` in the lock file and
needs a person to approve it before publishing.

The lock file stays beside the pack, never inside it, so it is not uploaded with a version.

## Review and approve

```bash
pnpm narration:review <pack-directory>
```

Opens a local page (printed in the terminal, on 127.0.0.1 only) that lists each line with its
text, recording and check results, lines that need attention first.

- **Approve** unlocks once the recording has been played to the end.
- **Reject** marks the line; the next `narration:generate` makes a new take with a new seed.
- **New take** rejects and regenerates at once. It appears when a narration config is found.

Decisions are written to the lock file straight away.

## Check a pack is ready to publish

```bash
pnpm narration:verify <directory ...>
```

Validates each pack and fails unless every narrated node carries the exact recording a person
approved. Auto-approved lines are refused until trust mode exists (ADR 0010 §4). Run it before
publishing a narrated pack.

## Config

```json
{
  "schemaVersion": 1,
  "defaultProfile": "narrator",
  "profiles": {
    "narrator": { "en": { "engine": "fake", "settings": { "format": "wav" }, "licence": "…" } }
  },
  "characters": { "guide": "narrator" }
}
```

Packs never name an engine. To change tools, change the profile and run the command again.

## Engines

| Id     | Use                                                                               |
| ------ | --------------------------------------------------------------------------------- |
| `fake` | Tests and trying the pipeline: a tone (`format: wav`) or silence (`format: mp3`). |

A new engine is one adapter file implementing `SpeechEngine`, registered in `src/engines.ts`.
It must pass `describeEngineContract` from `@adventure-buddy/narration/testing`.
