# Child experience: redesign plan

Date: 2026-12-19. Based on the v1 and v2 audits and the owner's decisions: direct entry, animated
companion, v1-style missions.

## Current and new experience

| Moment     | Before                                  | After                                                                               |
| ---------- | --------------------------------------- | ----------------------------------------------------------------------------------- |
| Open app   | Parent dashboard                        | Child home with the dragon and **I'm Bored!** (after a parent has signed in once)     |
| Profile    | Child chooses every time                | Resolved automatically; a grown-up chooses when there are several                     |
| Adventure  | Child chooses a card                    | A random eligible one, avoiding the previous one                                      |
| Story      | Text and a button                       | Dragon speaks in a bubble, **Hear Again**, one big button                             |
| Mission    | Text and buttons                        | Mission card, dragon, stars for progress, one big done button                         |
| Finish     | Text and "Back to adventures"           | Celebration, then **Another Adventure!** returns to home                              |
| Refresh    | Back to the parent dashboard            | Stays in child mode and offers to keep going                                          |

## State mapping

```text
HOME ──I'm Bored!──▶ choose adventure ──▶ POST /adventure-sessions
  dialogue                        → Story screen      → continue
  physical_activity, observation  → Mission screen    → activity_completed / observation_done / activity_skipped
  choice, question                → Choice screen     → choice_selected / answer_selected
  reward                          → Story screen, celebrating → continue
  completion, status completed    → Finish screen     → HOME
  paused / abandoned / expired    → Paused / ended message
```

The server still decides every step. Button labels on steps come from the content ("Done!" is the
pack's `doneLabel`), as before.

## Decisions within the brief

- **Who is playing.** One profile: used automatically. Several: the parent starts child mode for a
  named child and this device remembers that choice. If there is no valid choice, the child sees
  "Ask a grown-up". Guessing is not safe, because the age band decides which activities are offered.
- **Reload and launch.** Launching opens the child home. After a grown-up's press-and-hold, the
  parent area stays open, including across reloads, until child mode starts or the app is closed.
- **Kept on the device:** opaque ids only (child, previous adventure, open session, activity keys
  already shown). No names or story text. Cleared on sign out.
- **Progress.** The contract has no totals, and adding a field would break installed copies that
  still run the old strict schema. So progress shows missions reached so far, taken from steps the
  server returned, without a total. A later additive contract change could supply one.
- **Sound without recordings.** If a step has no recording, or it fails, the device's own offline
  voice reads the step. Only voices marked as local are used, so no text is sent to a speech
  service. It needs no permission, dependency or provider. Parents' "voice off" setting still stops
  it from starting by itself.
- **Grown-up information stays.** Supervision and setting appear on the first story screen; stop
  instruction, alternative, skip and grown-up notes stay on every mission.

## Components (`apps/web/src/child`)

- `components/`: `DragonArt` (the artwork), `CharacterCompanion` (moods), `ChildScreen`,
  `ChildButton`, `SpeechBubble`, `HearAgain`, `MissionTrail`, `Celebration`
- `screens/`: `ChildHome`, `StoryScreen`, `MissionScreen`, `ChoiceScreen`, `FinishScreen`
- `narrator.ts` (recording, then device voice), `selection.ts` (pure profile and adventure rules),
  `device.ts` (what this device remembers)
- Changed: `ChildMode`, `Player`, `InteractionView`, `useStepAudio`, `styles`, `App`, `Dashboard`

## Assets

Only the dragon, as code. See `child-experience-v1-asset-map.md`.

## Tests

Unit: selection rules, device memory, narrator, companion moods. Component: home, resume, double
taps, failures, each screen, and every existing player test. Browser: the full flow on phone and
tablet, refresh, pause and stop, reduced motion, accessibility, offline and reconnect.

## Risks

- Update notices appear only in the parent area (ADR 0008), which is now opened less often. Closing
  the app completely also applies a waiting update.
- Device voices differ, and some devices have none. Recordings remain the intended experience.
- Safari may block sound until a tap. **Hear Again** glows when that happens.
- A random pick means a parent no longer sees each adventure first. Supervision needs are shown on
  the story screen; a parent preview or allow-list would be a separate feature.
