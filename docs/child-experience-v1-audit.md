# Child experience: v1 audit

Date: 2026-12-19. Read-only review of the original Adventure Buddy web app ("v1"), run locally and
read in full. Paths are relative to v1's web app folder. Story titles, story text and the location
of v1 are left out on purpose: this repository is public (`CONTENT-NOTICE.md`).

A later Flutter client was also checked. It has no companion (a generic person icon stands in for
one), no audio player and no artwork, so it is not a visual reference.

## Architecture

- React 19, Vite, Tailwind 4, `framer-motion` for all motion, `wouter` for four routes.
- Every story is bundled in the browser (`src/data`). The chosen story lives in a module variable
  (`src/store.ts`), so a refresh loses the adventure.
- No accounts, profiles, age checks, safety information, pause, skip or stop.

## Screens

| Screen  | File                          | One idea                 | What is on it                                                                                             |
| ------- | ----------------------------- | ------------------------ | --------------------------------------------------------------------------------------------------------- |
| Home    | `src/pages/Landing/index.tsx` | "Press the big button"   | App name, one question, large dragon, **I'm Bored!**. Sky blue to purple.                                  |
| Story   | `src/pages/Story/index.tsx`   | "Listen to the dragon"   | Title, speech bubble pointing down at the dragon, **Hear Again**, **Let's Go!**. Teal to sky blue.          |
| Mission | `src/pages/Mission/index.tsx` | "Go and do this"         | Three dots, white card with a yellow edge, large icon, short instruction, **Hear Again**, **Done!**. Orange to pink. |
| Finish  | `src/pages/Finish/index.tsx`  | "You did it"             | "You Saved The Day!", dragon with arms up, confetti, **Hear Again**, **Another Adventure!**. Yellow to orange. |

Each screen has one dominant button at the bottom, in the same place, with a solid "3D" lower edge.
Colour tells the child that the screen changed even if they cannot read it.

## Companion and motion

- One inline SVG (`src/components/Character/index.tsx`): teal round body and head, pale belly, three
  yellow spikes, big white eyes, pink cheeks, darker snout.
- Two states only: normal (arms down, small smile) and celebrating (arms up, bigger smile, pupils up).
- The only movement is a slow bob. The face never moves, and nothing changes while it "speaks".
  Pages wrap it in a second bob, so it moves twice.
- It is missing from the mission screen, where a child would benefit from encouragement.
- Buttons pulse forever; cards and bubbles spring in; 40 pieces of confetti burst once.

## Audio

- `src/components/AudioPlayer/AudioPlayer.tsx`: an autoplaying `<audio>` plus a **Hear Again** button.
- Playback failures are swallowed. There is no mute, and nothing shows that sound is blocked.
- Intro, mission and ending recordings exist for 9 of the 25 stories: 45 files with sound. The
  other 80 files are empty placeholders, so those stories are silent.

## Keep in v2

- The dragon, unchanged in shape and colour.
- One idea, one big button per screen; the button is always in the same place.
- The four colour moods, the speech bubble, the yellow-edged mission card, progress dots, confetti.
- Very short text, and **Hear Again** beside anything spoken.

## Improve in v2

- A face that moves: blinking, a talking mouth while sound plays, curious and excited poses.
- The companion on the mission screen too.
- Contrast: white on pale sky blue (title) and pale dots on peach are hard to see.
- Reduced motion, focus handling, safe areas, landscape and tablets.
- Real failure states, and progress that survives a refresh.

## Do not copy

- Bundled stories or any story text, titles or recordings (they are private content).
- Client-side progression, and any skipping of age, safety, stop or skip information.
- The fixed 2.5 second loading screen before every step: it only adds waiting.
- `framer-motion` and the unused component kit (CSS is enough), and the web font from a third party
  (privacy, and our CSP blocks it).
- Endlessly pulsing buttons: they compete with the dragon and make targets move under a finger.
