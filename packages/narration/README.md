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
| `--trust <file>`        | `narration.trust.json` beside the pack directory    |
| `--locale en`           | `en`, the only locale for now                       |
| `--post-process ffmpeg` | `passthrough` skips ffmpeg and the automatic checks |

It needs [ffmpeg](https://ffmpeg.org/) on the `PATH`, or its path in `NARRATION_FFMPEG`.

Each run:

1. reads and fully validates the pack;
2. makes one line per node, in the same words the device voice would say;
3. reuses lines whose text, voice, engine version and post-processing are unchanged;
4. synthesises the rest, then trims, normalises to −16 LUFS and encodes mono 44.1 kHz mp3;
5. runs the automatic checks: length for the number of words, pauses, level and clipping;
6. writes the media, then `pack.json`, then the lock file, then the trust registry.

A failed run leaves `pack.json` as it was. A new line is `generated` in the lock file and needs
a person to approve it before publishing, unless its voice track is trusted (see Trust mode).

The lock file stays beside the pack, never inside it, so it is not uploaded with a version.

## Review and approve

```bash
pnpm narration:review <pack-directory>
```

Opens a local page (printed in the terminal, on 127.0.0.1 only) that lists each line with its
text, recording and check results: spot checks first, then lines that need attention.

- **Approve** unlocks once the recording has been played to the end.
- **Reject** marks the line; the next `narration:generate` makes a new take with a new seed.
- **New take** rejects and regenerates at once. It appears when a narration config is found.

Decisions are written straight away: to the lock file, and to the voice track's record in the
trust registry (`--trust <file>`, default beside the pack directory).

## Check a pack is ready to publish

```bash
pnpm narration:verify <directory ...>
```

Validates each pack and fails unless every narrated node carries the exact recording a person
approved, or one auto-approved by a voice track that is trusted now. Pending spot checks do
not block. Run it before publishing a narrated pack. `--trust <file>` names the registry.

## Trust mode

Trust belongs to a **voice track**: one profile and locale with one engine version, model,
voice settings and post-processing. Changing any of them, an audio.cpp upgrade included,
starts a new track, and every new track is `supervised`: each line needs a person.

The tracks live in `narration.trust.json` (private, beside the narration config). Every
approval and rejection on the review page is added to its track's record. A line approved before
trust mode existed is added once, at the time it was approved, the next time
`narration:generate` reuses it.

```bash
pnpm narration:trust narration.trust.json                    # every track and its record
pnpm narration:trust narration.trust.json --promote <track>  # the owner, at a terminal
pnpm narration:trust narration.trust.json --demote <track> --reason "…"
```

- **Promotion** is the owner's decision. It is refused until the track has 50 approved lines
  from at least 2 packs and at most 1 rejection in its last 30 decisions. It then asks the
  owner to type the track id at a terminal, so no script can promote a track.
- **Trusted:** a new line that passes every automatic check is `auto-approved`, and 10% of
  them are drawn for a spot check, shown first on the review page. A line that fails a check,
  or was not checked (`--post-process passthrough`), still needs a person.
- **Demotion** is automatic: rejecting any auto-approved line, or 3 new lines in a row failing
  an automatic check, makes the track supervised again. Its auto-approved lines then need a
  person before `narration:verify` passes.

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

## Pronunciation lexicon

Names, numbers and sound effects can be spelled the way they should sound. The lexicon is plain
data: whole words or phrases, matched case-sensitively, never patterns.

```json
{
  "lexicon": { "en": [{ "word": "Ember", "say": "Em-ber" }] },
  "profiles": {
    "narrator": { "en": { "engine": "…", "lexicon": [{ "word": "ZOOM", "say": "zoooom" }] } }
  }
}
```

A voice's own entries win over the shared ones. The lock file keeps the pack's text and, when
it differs, what the engine was given (`spoken`). Changing an entry regenerates only the lines
it touches.

## Engines

| Id              | Use                                                                               |
| --------------- | --------------------------------------------------------------------------------- |
| `fake`          | Tests and trying the pipeline: a tone (`format: wav`) or silence (`format: mp3`). |
| `elevenlabs`    | The hosted ElevenLabs API, for the version 1 voice.                               |
| `audiocpp-cli`  | [audio.cpp](https://github.com/0xShug0/audio.cpp)'s `audiocpp_cli`, run locally.  |
| `audiocpp-http` | An `audiocpp_server` on another machine, reached through an SSH tunnel.           |

### `elevenlabs`

Needs `ELEVENLABS_API_KEY` in the environment (never in a config file). `ELEVENLABS_BASE_URL`
may name a regional host such as `https://api.eu.residency.elevenlabs.io`.

```json
{
  "engine": "elevenlabs",
  "settings": { "voiceId": "<voice id>", "model": "eleven_multilingual_v2" },
  "licence": "ElevenLabs plan terms; owner-made voice clone"
}
```

| Setting                                 | Default           |
| --------------------------------------- | ----------------- |
| `voiceId`, `model`                      | required          |
| `voiceRevision`                         | `"1"`             |
| `outputFormat`                          | `mp3_44100_128`   |
| `stability`, `similarityBoost`, `style` | 0.5, 0.75, 0      |
| `useSpeakerBoost`, `speed`              | true, 1 (0.7–1.2) |
| `languageCode`                          | not sent          |
| `applyTextNormalization`                | `auto`            |

- Every voice setting is sent with each request, so changing the voice in the ElevenLabs
  dashboard cannot change recordings without the lock file noticing.
- ElevenLabs gives voices no version. After retraining or replacing a voice under the same id,
  bump `voiceRevision`: every line is then generated and reviewed again.
- Rate limits, server errors and network failures are retried up to 4 times, honouring
  `Retry-After`. A refused key or invalid request is not retried. Each request times out
  after 60 s.
- ElevenLabs keeps generated text and audio in the account's history; zero retention is
  for enterprise plans only. Only pack text is sent, never child data.
- ElevenLabs calls its seed "best effort", so the same seed may not give the same audio.
  The lock file, not the seed, is what keeps approved recordings stable.

### `audiocpp-cli`

Runs audio.cpp on this machine: the text never leaves it. Build or install audio.cpp and its
models first (see its README), then set:

| Variable               | Meaning                                                        |
| ---------------------- | -------------------------------------------------------------- |
| `AUDIOCPP_CLI`         | Absolute path to `audiocpp_cli`                                |
| `AUDIOCPP_MODELS_ROOT` | Folder holding the models; `model` is a path inside it         |
| `AUDIOCPP_VOICES_ROOT` | Private folder of reference clips; `voiceRef` is a path inside |
| `AUDIOCPP_BACKEND`     | `metal` on Apple silicon by default, otherwise `cpu`           |
| `AUDIOCPP_THREADS`     | Default 4                                                      |

```json
{
  "engine": "audiocpp-cli",
  "settings": { "family": "kokoro_tts", "model": "kokoro", "voiceId": "af_heart" },
  "licence": "Apache-2.0"
}
```

```json
{
  "engine": "audiocpp-cli",
  "settings": { "family": "pocket_tts", "model": "pocket-tts", "voiceRef": "guide-v1.wav" },
  "licence": "CC-BY-4.0"
}
```

- Families: `kokoro_tts` (Apache-2.0), `pocket_tts` (CC-BY-4.0, attribution required),
  `supertonic` (OpenRAIL-M, use restrictions apply) and `voxcpm2` (Apache-2.0). Families with
  non-commercial or unclear licences are refused. Check each licence at its source before use.
- Use `voiceId` for a built-in voice, or `voiceRef` (plus `referenceText` for voxcpm2) to clone.
- The engine version is a hash of the binary plus the backend, so upgrading audio.cpp or
  switching backend makes every line again. A changed reference clip does too. After replacing
  model files at the same path, bump `modelRevision`.
- Models and clips must stay inside their roots; links that lead out are refused.
- Each line may take up to 5 minutes, as the first one also loads the model.

### `audiocpp-http`

Calls an `audiocpp_server` that keeps the model loaded, for example on a home server without a
GPU. The server has no authentication, so it listens only on its own loopback and this machine
reaches it through an SSH tunnel. Plain http is accepted only on `127.0.0.1` or `localhost`;
anything else must be https.

```bash
ssh -N -L 127.0.0.1:8089:127.0.0.1:8080 <user>@<server>   # in its own terminal
AUDIOCPP_SERVER_URL=http://127.0.0.1:8089 pnpm narration:generate <pack-directory>
```

| Variable                 | Meaning                                                   |
| ------------------------ | --------------------------------------------------------- |
| `AUDIOCPP_SERVER_URL`    | Scheme, host and port only, e.g. `http://127.0.0.1:8089`  |
| `AUDIOCPP_SERVER_VOICES` | Where the server sees its clips folder. Default `/voices` |

```json
{
  "engine": "audiocpp-http",
  "settings": { "model": "pocket-en", "voice": "alba" },
  "licence": "CC-BY-4.0"
}
```

```json
{
  "engine": "audiocpp-http",
  "settings": {
    "model": "pocket-en",
    "voiceRef": "guide-v1.wav",
    "voiceRefSha256": "<sha256sum of the clip on the server>"
  },
  "licence": "CC-BY-4.0"
}
```

- `model` is the server's model id (`--model-id`), listed by `GET /v1/models`. Built-in voices
  are listed by `GET /v1/audio/voices?model=<id>`.
- Set exactly one of `voice` or `voiceRef`. A `voiceRef` is relative to the server's clips
  folder and needs `voiceRefSha256`: the adapter cannot read the clip, so a replaced clip is
  noticed only through this hash. Change it, and every line is made again.
- The engine version comes from the server's `/health` (release, commit and backend), so
  upgrading the server makes every line again. After changing the model behind the same id,
  bump `modelRevision`.
- A busy server (503) and network failures are retried 3 times; a refused request is not.
- Same text, voice and seed give the same audio, so a rejected line's new seed gives a new take.

Running the server with Podman, as a user service that starts on boot:

```ini
# ~/.config/containers/systemd/audiocpp.container
[Container]
ContainerName=audiocpp
# Pin the image by digest in practice.
Image=ghcr.io/0xshug0/audio.cpp:0.9.9-full-cpu
PublishPort=127.0.0.1:8080:8080
Volume=%h/audio-cpp/models:/models:ro,Z
Volume=%h/audio-cpp/voices:/voices:ro,Z
NoNewPrivileges=true
DropCapability=ALL
ReadOnly=true
Exec=server --host 0.0.0.0 --port 8080 --backend cpu --threads 4 --no-ui \
  --model /models/PocketTTS-GGUF/english/pocket-tts-english-q8_0.gguf \
  --family pocket_tts --model-id pocket-en --task tts

[Service]
Restart=on-failure

[Install]
WantedBy=default.target
```

`--host 0.0.0.0` is inside the container only; `PublishPort` keeps it on the server's
loopback. Models come from `huggingface.co/audio-cpp/audio.cpp-gguf` (Pocket TTS English:
the q8_0 GGUF plus its `embeddings/` folder, about 290 MB). Kokoro needs the `-espeak` image
variant, which includes GPL-3.0 eSpeak NG.

## Compare voices blind

```bash
pnpm narration:compare --config narration.config.json --profiles guide,guide-local \
  --pack <pack-directory> --out <new-folder>
```

Renders the first 10 lines (`--count`, or `--text "…"` instead of `--pack`) through each
profile with the same post-processing, so all takes are equally loud. Takes are saved under
letters shuffled per line. Open `index.html`, pick the best take for each line, then press
Reveal. `key.json` says which profile made which letter; do not open it before listening.
Paid engines are charged for every line of every profile.

A new engine is one adapter file implementing `SpeechEngine`, registered in `src/engines.ts`.
It must pass `describeEngineContract` from `@adventure-buddy/narration/testing`.
