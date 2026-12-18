# Child experience: v1 asset map

Only assets that exist in v1, with paths relative to its web app folder. See
`child-experience-v1-audit.md` for what is left out of this public document and why.

| Asset                | Original v1 path                                              | Purpose                                  | v2 usage                                                                                          |
| -------------------- | ------------------------------------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Dragon character     | `src/components/Character/index.tsx` (inline SVG)             | Companion: normal and celebrating poses  | **Reused.** Same shapes and colours in `apps/web/src/child/components/DragonArt.tsx`               |
| Character animation  | same file (`framer-motion` bob)                               | Idle bob                                 | Rebuilt in CSS, with new moods                                                                    |
| Backgrounds          | Tailwind gradient classes in `src/pages/*/index.tsx`          | One colour mood per screen               | Same colour pairs in `apps/web/src/child/components/ChildScreen.tsx`                               |
| Big button           | `src/components/AdventureButton/index.tsx`                    | Main action                              | Look reused (coral or teal, solid lower edge), without the endless pulse                           |
| Speech bubble        | `src/components/SpeechBubble/index.tsx`                       | Story text                               | Look reused                                                                                       |
| Mission card         | `src/components/MissionCard/index.tsx`                        | Instruction                              | Look reused; the icon comes from the step's own picture or its type                                |
| Confetti             | `src/components/Celebration/index.tsx`                        | Finish screen                            | Same colours and shapes, rebuilt in CSS                                                           |
| Hear Again           | `src/components/AudioPlayer/AudioPlayer.tsx`                  | Replay                                   | Behaviour reused on top of v2's step audio                                                        |
| Story recordings     | `public/audio/dragon/{intro,missions,ending}/*.mp3`           | Narration (45 with sound, 80 empty)      | **Not copied.** Private content: belongs in private packs, served step by step (ADR 0007)          |
| Story text and icons | `src/data/`                                                   | Stories, instructions, emoji per mission | **Not copied.** Private content                                                                   |
| Favicon              | `public/favicon.svg`                                          | Plain coloured square                    | Not used                                                                                          |

v1 has no bitmap illustrations, sprites, Lottie files, sound effects or bundled fonts. Its font
(Nunito) was loaded from a third party; v2 uses the device's rounded system font instead.

The dragon is © Adventure Buddy, all rights reserved. It is in this repository by the owner's
decision (2026-12-19) and is not covered by the Apache-2.0 licence. See `CONTENT-NOTICE.md`.
