# Child experience: v2 audit (before the redesign)

Date: 2026-12-19, at commit `dfbf120`.

## Flow

Sign in → parent dashboard → **Start child mode** → "Who is playing?" → adventure cards → player →
"Back to adventures". Reloading always returned to the parent dashboard, so a child could leave child
mode by refreshing the page.

## Components (`apps/web/src/child`)

| File                  | Role                                                                                     |
| --------------------- | ---------------------------------------------------------------------------------------- |
| `ChildMode.tsx`       | Profile picker, adventure list, then the player                                           |
| `Player.tsx`          | Holds the server's session view; sends commands; pause, stop, offline and retry handling  |
| `InteractionView.tsx` | Renders one step: dialogue, choice, activity, observation, question, reward, completion    |
| `useStepAudio.ts`     | Plays the step's recording; repeat, mute                                                  |
| `HoldToExit.tsx`      | Two-second press that returns to the parent area                                          |

## API and session lifecycle

- `GET /children`, `GET /adventures`, `POST /adventure-sessions` (starts, or resumes that child's
  open session for that adventure), `GET /adventure-sessions/:id`, `POST …/commands`, `POST …/abandon`.
- Session status: `active`, `paused`, `completed`, `abandoned`, `expired` (24 hours after the last step).
- The browser holds only the current step. Each command carries the expected session version and an
  idempotency key; a conflict returns the current view; a lost command is resent once with its key.
- There is no endpoint that lists a child's open sessions.

## State, audio, offline

- React state only. Nothing about the session was kept on the device, so a refresh lost the place
  until the child chose the same adventure again.
- Audio: one recording per step through the API, optional. The public demo pack has none.
- The app shell is cached, never the API (ADR 0008). Offline, the step stays visible and is disabled.

## Safety already in place

Stop instruction, alternative, supervision, setting, intensity, materials and a skip button on every
activity; adventures filtered by age band; hold to exit; no links, camera, microphone or location.

## Limitations

1. Two menus before any play, and plain styling. Text carries almost everything.
2. The companion is a name label, or a still portrait if the content has one.
3. No progress: the step contract has no step number or total, and adventures branch.
4. No narration at all when a step has no recording.
5. Profiles have no server-side "default" or "last used" marker.

## Proposed changes

Frontend only. No change to the API, contracts, database, engine or content format. See
`child-experience-redesign-plan.md`.
