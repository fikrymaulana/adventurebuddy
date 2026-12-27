# ADR 0010 — Generating narration audio for content packs

- Status: Accepted
- Date: 2026-12-26

## Context

Each step can already carry a recording. A node names an `audio` asset, and the asset is a
content-hashed `media/<sha256>.mp3` (ADR 0006, ADR 0007). When a step has no recording, the
child app reads the text with the device's own voice (`apps/web/src/child/narrator.ts`). That
fallback works without a network, but it sounds flat and varies from device to device.

Version 1 used recordings made with ElevenLabs. New adventures need recordings of a similar
quality, made without hand work for every line. The candidate tool is
[audio.cpp](https://github.com/0xShug0/audio.cpp), a ggml-based C++ engine that runs many
open text-to-speech models locally. It offers:

- a CLI (`audiocpp_cli --task tts --family <family> --model <path> --text … --out x.wav`);
- an HTTP server with `POST /v1/audio/speech`;
- built-in voices (`--voice-id`) and voice cloning from a reference file (`--voice-ref`).

It is young: about six months old, with a release every one to three weeks and many models
marked experimental. Each model keeps the licence of its original release, and some are
non-commercial. Better tools will keep appearing, so the engine has to be easy to replace.

## Decision

### 1. Narration is generated while authoring, never while a child plays

- Generation is an operator step in the private content pipeline. It runs before
  `content:validate` and the upload.
- The API, the adventure engine and the web app do not change. They only ever see an mp3
  asset referenced by a node, exactly as today.
- No step text is sent anywhere at play time, and no child data is involved.
- The device voice remains the fallback for steps without a recording.

**The pack format is the seam.** Whatever tool made a file, the runtime cannot tell. That is
what keeps the engine replaceable.

### 2. A new tooling package, `packages/narration`

The package is used only by CLI scripts. `apps/api`, `apps/web` and `packages/adventure-engine`
must not import it, and a lint rule enforces this.

```text
pack.json + strings ─▶ extract lines ─▶ resolve voice ─▶ SpeechEngine ─▶ post-process ─▶ hash
                                                          (adapter)       (ffmpeg)        │
pack.json (assets + node.audio) ◀─ narration.lock.json ◀──────────────────────────────────┘
```

#### The port

The port is the only thing the pipeline knows about an engine.

```ts
interface SpeechEngine {
  /** Stable id plus version, recorded in the lock file, e.g. "audiocpp-cli@0.9.9". */
  describe(): Promise<{ id: string; version: string; formats: AudioFormat[] }>;
  synthesize(request: SynthesisRequest, signal?: AbortSignal): Promise<SynthesisResult>;
}

interface SynthesisRequest {
  text: string; // already normalised
  locale: string; // BCP 47, e.g. "en", "id"
  voice: EngineVoiceSettings; // opaque to the pipeline, validated by the adapter's own Zod schema
  seed?: number; // for repeatable output where the engine supports it
}

interface SynthesisResult {
  audio: Uint8Array;
  format: 'wav' | 'mp3';
  sampleRate?: number;
}
```

#### Adapters

Each adapter is a single file. Each one validates its own settings with Zod and is covered by
contract tests that every adapter must pass.

| Adapter         | How it works                                                                                           | When                                             |
| --------------- | ------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| `fake`          | Generates a short deterministic tone                                                                   | Tests and CI; needs no binary or network         |
| `audiocpp-cli`  | Runs `audiocpp_cli` with `execFile` and an argument array (never a shell), in a temporary directory    | First real engine                                |
| `audiocpp-http` | Calls an `audiocpp_server`, which keeps the model loaded between lines, over loopback or an SSH tunnel | Built: the owner's home server, CPU only         |
| `elevenlabs`    | Calls the hosted API with the version 1 voice, using a key taken from the environment                  | Reference voice for consistency (owner approved) |

- The binary path, model root and backend come from environment variables, never from packs.
- Adding a new engine means adding one adapter file and its settings schema. Nothing else
  changes.

#### Voice profiles

Voice profiles keep engines out of content.

- Packs and characters never name an engine. A private `narration.config.json`, kept next to
  the packs, maps a **voice profile** (for example `guide`) to engine settings per locale:

  ```json
  {
    "profiles": {
      "guide": {
        "en": {
          "engine": "elevenlabs",
          "settings": { "voiceId": "<version 1 voice id>", "model": "<model id>" }
        }
      },
      "guide-local": {
        "en": {
          "engine": "audiocpp-cli",
          "settings": {
            "family": "pocket_tts",
            "model": "pocket_tts",
            "voiceRef": "<private reference clip from version 1>"
          }
        }
      }
    },
    "characters": { "guide": "guide" }
  }
  ```

- Swapping tools is an edit to this file followed by a regenerate.
- The demo pack's config lives in `examples/demo-content` and uses only built-in voices.

### 3. The pipeline

1. **Extract.** Collect one line per spoken node in the pack's locale: `dialogue`, `reward` and
   `completion` text, plus the `choice`, `question` and `observation` prompts and the
   `physical_activity` instruction. The voice comes from the node's `character`, or from a
   default profile.
2. **Normalise.** Apply a per-locale pronunciation lexicon (names, numbers, sound effects
   written as words) and an optional per-engine override. This is plain data, never code.
3. **Synthesise** through the chosen adapter. Retry with backoff, and enforce a timeout for
   every line.
4. **Post-process** with ffmpeg, the one external binary:
   - trim silence at both ends;
   - normalise loudness to one target for every engine (for example −16 LUFS);
   - mono, 44.1 kHz, mp3.

   Every engine therefore sounds equally loud. The output also satisfies ADR 0007, which allows
   mp3 only, while audio.cpp writes WAV.

5. **Store.** Hash the file and write it to `media/<sha256>.mp3`. Add or replace the asset, set
   `node.audio`, then run the existing validator.
6. **Record** each line in `narration.lock.json`, kept in the private repository and not in the
   pack (the pack schema is strict and stays as it is).
   - The lock key is a hash of: normalised text, locale, resolved voice settings, the engine's
     id and version, and the post-processing version.
   - Each entry also records the output hash, the model licence and a review state
     (`generated`, `approved`, `auto-approved` or `rejected`).
   - Unchanged lines are never regenerated.
   - Changing an engine, model or voice regenerates only what it affects.

### 4. People approve recordings first; trusted voices can publish on their own later

The owner wants every recording checked by a person until the output has proven itself, and
then publishing without a person for each line.

#### Voice tracks

- Trust is held by a **voice track**, not by the tool in general. A track is the fingerprint
  of: voice profile, locale, engine id and version, model, resolved voice settings and
  post-processing version.
- Changing any of these makes a new track, and a new track always starts supervised. An
  audio.cpp upgrade or a voice tweak can therefore never inherit trust it has not earned.

#### Automatic checks (every line, in every mode)

- Duration fits the text length, using words per second within a range.
- No long silences inside the line, no clipping, and loudness on target.
- Optional round trip: transcribe the recording (audio.cpp also runs ASR models) and compare
  the transcript with the text. Missing, repeated or invented words are a failure.
- Any line that fails a check goes to human review, whatever the track's mode.

#### Modes

| Mode         | What publishing needs                                                                                                                                    |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `supervised` | Every line `approved` by a person (the default for every new track)                                                                                      |
| `trusted`    | Lines that pass the automatic checks are `auto-approved`. A random sample (for example 10%) is still queued for listening, but does not block publishing |

- **Promotion is a human decision.** `narration:trust <track>` shows the track's record, for
  example approved lines, packs covered and rejections among the recent lines. It refuses
  until the thresholds are met, for example 50 approved lines across at least 2 packs and no
  more than 1 rejection in the last 30. The owner then confirms the promotion, and it is
  recorded with the date.
- **Demotion is automatic.** A rejected spot check, or a run of failed automatic checks,
  returns the track to `supervised`.

#### Tooling

- `narration:review` opens a local page that lists each line with its text, its audio and its
  check results. It offers approve, reject and regenerate (with a new seed), and the queue
  shows pending spot checks first.
- `narration:verify` fails when any node's audio is missing from the lock file, or is neither
  `approved` nor `auto-approved` under a track that is trusted at validation time. It also
  validates the pack fully, as `content:validate` does. It is its own command, not a
  `content:validate` flag, because the content provider must not depend on authoring tools
  (amended 2026-12-26, while building step 3).
- Approving is possible only after the line has been played to the end, and only for the exact
  recording that was played: a page left open over an older take cannot approve a new one.

### 5. Choosing an engine is a measured step

- `narration:compare` renders the same set of about 10 lines through every configured profile,
  so they can be compared blind.
- The criteria are naturalness, warmth, clarity at a slow pace, pronunciation, the licence and
  speed on the target machine.
- The result is recorded in this ADR, or in the next one that supersedes it.

- English only for now. Locales stay in the data model, so adding one later means adding a
  profile entry, not changing code.
- The version 1 ElevenLabs voice is the benchmark. A local engine replaces it for a track only
  if listeners cannot reliably tell them apart, or prefer the local one.

Starting candidates, based on audio.cpp's own tables and not yet listened to:

| Approach                                    | Families to try                                                                       |
| ------------------------------------------- | ------------------------------------------------------------------------------------- |
| Clone the version 1 voice from a short clip | `pocket_tts` (CC-BY-4.0), `voxcpm2` (Apache-2.0)                                      |
| Built-in voices                             | `kokoro_tts` (Apache-2.0), `supertonic` (OpenRAIL-M)                                  |
| Excluded for now                            | `omnivoice`, `f5_tts` and others marked non-commercial; `piper_tts` (licence unclear) |

### 6. Safety, licences and privacy

- Use only models whose licence allows this use. Check each one at its source, not only in
  audio.cpp's table, and record it in the lock file. OpenRAIL-M carries use restrictions that
  must be followed.
- The owner allows the version 1 ElevenLabs voice for consistency. It is a voice the owner
  cloned, not a library voice, so it may also be used as a local `voiceRef`. The speaker's
  consent must cover use outside ElevenLabs as well. Calls to ElevenLabs must stay within the
  account's plan.
- No other real person's voice is cloned without written consent.
- The `elevenlabs` adapter sends step text, which is proprietary but never child data, to a
  third party. Local engines keep it on the authoring machine.
- Reference clips are private content, kept with the packs and never in this repository.
- No credentials or private paths are committed. The public repository contains only the
  package, the `fake` adapter, the demo configuration and the demo pack's recordings (§7).

### 7. Recordings for the public demo pack

- The demo pack's recordings may be committed to this repository. The owner approved this.
- They are committed only once they have been approved through the same review as private
  packs, so someone trying the demo hears the same quality as a real adventure.
- Until then the demo keeps using the device voice. Weaker recordings are never committed in
  between.
- Later recordings replace the files in one change, with a new pack version, and are
  approved again.
- The change that adds them also does the following:
  - lists the recordings as a second owner-approved exception in `CLAUDE.md` boundary 1 and in
    `CONTENT-NOTICE.md`, all rights reserved like the dragon artwork. The voice belongs to a
    real person, so the code licence does not cover it;
  - commits the demo's `narration.lock.json`, so the files can be traced to the engine, model
    and approval;
  - keeps the reference clip out of the repository.

## Consequences

- Replacing audio.cpp means writing one adapter and changing configuration. Packs, the API and
  the app are untouched.
- Each audio.cpp release is pinned by its version in the lock file. Upgrading it regenerates
  affected lines on purpose, and those lines are reviewed again.
- Authoring needs ffmpeg and, for real engines, the engine binary and model files. CI uses
  only `fake`.
- No new npm dependency is expected: `execFile`, `fetch` and Zod are already available.
- Pack media grows by roughly 20–60 kB per line, well within the 5 MB per-file cap.

## Implementation plan (small, reviewable steps)

1. `packages/narration`: the port, the `fake` adapter, extraction, the lock file and a
   pack-writer, all tested against the demo pack. Add a lint rule that keeps runtime packages
   from importing it.
2. The ffmpeg post-processor, the automatic checks (without ASR) and the `narration:generate`
   CLI.
3. `narration:review` and `narration:verify`, in `supervised` mode only.
4. The `elevenlabs` adapter, so new packs can use the version 1 voice straight away.
5. The `audiocpp-cli` adapter with its settings schema, plus a manual smoke script (not run in
   CI). Then `narration:compare` and a listening session against the ElevenLabs voice.
6. Trust mode: track fingerprints, `narration:trust`, spot-check sampling and automatic
   demotion (built 2026-12-26). Tracks and every person's decision are kept in a private
   `narration.trust.json` beside the narration config, because rejections must be counted
   after the lock file has moved on to a new take. Promotion asks the owner to type the track
   id at a terminal and cannot be scripted. "A run of failed automatic checks" is 3 new lines
   in a row, and rejecting any auto-approved line, spot check or not, demotes the track.
7. The `audiocpp-http` adapter (built, 2026-12-26: the owner runs `audiocpp_server` on a home
   server, bound to its loopback and reached through an SSH tunnel, because the server has no
   authentication). Optional: the ASR round-trip check.

## Owner decisions (2026-12-26)

1. English only for now.
2. The version 1 ElevenLabs voice may be used for consistency. It is an owner-made clone, so
   it may also be used as a local cloning reference (§6).
3. Every recording is approved by a person before publishing. Once a voice has proven itself,
   it may publish without per-line review (trust mode, §4).
4. The trust thresholds in §4 are accepted: 50 approved lines across at least 2 packs, no more
   than 1 rejection in the last 30 lines, and a 10% spot check.
5. Recordings for the public demo pack may be committed once approved recordings of that
   quality exist (§7).
