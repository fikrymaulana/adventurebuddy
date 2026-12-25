# Product Specification — Adventure Buddy 2.0

## 1. Product summary
**Positioning:** Turning screen time into real-world exploration.

Adventure Buddy is a character-led experience that turns a child's moment of boredom into an imaginative mission involving movement, observation, creativity, or discovery in the physical world. The device is a guide and companion, not the main activity.

- Primary audience: children approximately 4–8.
- Account owner and administrator: parent or caregiver.
- Platform: responsive PWA.
- Interaction: hybrid voice, visuals, and touch.
- Product strategy: reusable open-source adventure engine with proprietary server-side adventure content.

## 2. Vision and desired outcomes

### Child outcomes
- Understand a mission without needing to read independently.
- Make simple, meaningful choices.
- Complete a safe real-world activity.
- Feel encouraged, not judged or pressured.
- Be able to repeat instructions, pause, skip, or stop.

### Parent outcomes
- Set up a child profile with minimal information.
- Preview an adventure and its safety requirements.
- Choose suitable adventures.
- Control audio and basic settings.
- Review a simple completion history.
- Delete profiles and request account/data deletion.

### Product success hypotheses
- A parent can create a profile and launch a demo adventure without assistance.
- A child can understand the first mission using voice and visuals.
- The child spends more of the adventure doing the activity than watching the screen.
- Interrupted sessions recover safely.
- Parents understand activity requirements before starting.

Do not optimize for screen time, compulsive return, streak pressure, or engagement loops.

## 3. Product principles
1. Real-world first: every adventure should prompt meaningful off-screen activity.
2. Minimal reading: concise language, audio, expressive visuals, large touch targets.
3. Child agency: choices should not punish a child for choosing differently.
4. Parent-supported: parent controls profiles, settings, and content access.
5. Safe by design: activities are age-appropriate and bounded.
6. Content-driven: new adventures should not require new application code.
7. Deterministic: scenario progression is predictable and testable.
8. Privacy by default: collect only what is necessary.
9. Graceful interruption: recover from network loss and app closure.
10. Accessible: voice helps but is never the only way to complete a critical action.

## 4. Personas

### Parent/caregiver
Owns the account, creates child profiles, previews activities, selects adventures, and supervises use.

### Child
Uses a simplified child-facing experience. A child profile is not an independent public account and must not expose account management or external navigation.

### Content operator
Trusted internal operator who validates, publishes, versions, and disables proprietary adventure packs.

## 5. Core journeys

### Guest play (default for new visitors)

- Open directly on the companion and **I'm Bored!**. No account, nickname, age selection or setup is required.
- Start immediately with adventures suitable for ages 4–5. A grown-up may hold the parent button to select ages 6–8 without registering. This choice resets on reload.
- Choose randomly from the published guest selection for the age band. Exclude the last adventure whenever another is eligible. Offer explicit resume for an eligible open adventure.
- Keep the public demo as the default for installations without a configured guest selection.
- Count completed adventures only. After the second completion show one optional reminder for grown-ups. Further play remains free of registration gates.
- Account creation and sign-in stay behind the grown-up hold control. Only signed-in profiles save completion history and personal preferences. Earlier guest activity stays separate.

### A. Optional parent onboarding
1. Parent signs up or signs in.
2. Parent creates a child profile using a nickname and broad age band.
3. Parent reviews supervision and privacy information.
4. Parent chooses available adventures.
5. Parent enters the child experience.

Acceptance:
- No unnecessary child personal information is required.
- Parent can edit/delete a profile.
- Parent controls are separated from the child experience.

### B. Start an adventure
1. The child home opens directly, with the companion and one button: **I'm Bored!**
2. For signed-in play the profile is already known: the only one, or the one a grown-up chose on this device.
3. For signed-in play the app picks a random adventure for the child's age band, avoiding the previous one.
4. The first step shows supervision needs, setting and duration for a grown-up.
5. Server creates a session and pins it to a content version.
6. Character introduces the mission.
7. Child indicates readiness using touch or an optional supported voice command.

Acceptance:
- Server checks availability and authorization.
- Client receives only the initial interaction, not the scenario graph.
- Audio can be replayed; visible instructions are always available.

(Changed 2026-12-19 by owner decision; the child no longer chooses a profile or browses cards.)

### C. Complete an activity
1. Character explains one short task.
2. Child moves away from the screen to do it.
3. Child returns and taps a completion control or uses an explicitly supported voice command.
4. Server validates the command against current state.
5. Server advances the scenario and returns the next interaction.
6. Character responds with positive reinforcement.

Acceptance:
- Client cannot select arbitrary next nodes.
- Duplicate commands do not duplicate rewards.
- Activity has a safe skip/stop path.

### D. Pause and resume
1. Child closes the PWA or loses connectivity.
2. Last confirmed state remains on the server.
3. On return, app offers resume or exit.
4. Server verifies session ownership, status, expiry, and pinned content version.
5. Current interaction is returned.

Acceptance:
- Browser memory is never the sole source of truth.
- No physical activity silently restarts.
- Expired/withdrawn content has a defined recovery path.

### E. Parent reviews progress
1. Parent opens dashboard.
2. Parent sees completed adventures and dates.
3. Parent can inspect basic summaries.
4. Parent can remove a profile or request account deletion.

Acceptance:
- No public leaderboard or social comparison.
- Progress is informational and non-competitive.

## 6. Functional requirements

### FR-01 Parent account
- Registration, login, logout, recovery, and account deletion.
- Secure session management and authentication rate limits.

### FR-02 Child profiles
- Create, read, update, delete.
- Store nickname and age band; exact birth date is not required for MVP.
- Multiple profiles per parent.
- Parent controls adventure availability.

### FR-03 Adventure catalogue
- List published adventures available to the parent.
- Return title, summary, age band, duration, activity categories, preview and safety metadata.
- Never return scenario source, unreached branches, private dialogue, or full asset manifests.

### FR-04 Adventure sessions
- Start, retrieve, resume, complete, abandon, and expire.
- Persist state server-side after each transition.
- Validate every transition server-side.
- Use session versioning and idempotency for commands.

### FR-05 Interaction renderer
MVP interaction types:
- `dialogue`
- `choice`
- `physical_activity`
- `observation`
- `question`
- `reward`
- `completion`

Every interaction has a visual fallback. Audio is optional and replayable.

### FR-06 Voice
- Play pre-recorded or generated audio associated with content.
- Provide replay, pause, and mute controls.
- Optional constrained voice commands such as “repeat”, “done”, and “stop”.
- No continuous recording or always-on microphone.
- Touch alternatives always available.

### FR-07 Progress and rewards
- Store completed adventure records and content-defined badges.
- No purchasable currency or punitive scoring.
- Rewards provide positive acknowledgement rather than pressure.

### FR-08 Parent dashboard
- Profiles, available adventures, completion history, settings, and privacy controls.
- Show activity and supervision preview before an adventure.

### FR-09 PWA
- Installable on supported browsers.
- Responsive phone/tablet layouts.
- Manifest and service worker.
- Cache application shell and non-sensitive static resources only.
- Do not cache private scenario payloads or authenticated API responses by default.
- Clear offline state and recovery guidance.

### FR-10 Content operations
- Validate content packs before publication.
- Publish immutable versions.
- Disable packs quickly.
- Keep publication and rollback audit records.

## 7. Non-functional requirements
- Responsive on mid-range mobile devices.
- Lean initial bundle; lazy-load non-critical assets.
- Transactional session transitions.
- Safe retries only for idempotent operations.
- Strong authorization on every profile/session request.
- Runtime validation at API boundaries.
- Large touch targets, high contrast, limited choices, reduced-motion support.
- No advertising SDKs or behavioral tracking in MVP.
- Defined retention/deletion policy before production.

## 8. MVP exclusions
- Open-ended AI conversations with children.
- Multiplayer and social features.
- GPS/geofencing.
- Camera-based activity verification.
- Public creator marketplace.
- Payments/subscriptions.
- Complex analytics.
- Public child profiles.

## 9. UX direction

### Child experience
- Full-screen, distraction-minimized UI.
- One instruction at a time.
- Character-led guidance.
- Large touch controls.
- Audio replay and visible text.
- Pause, repeat, stop, and “I'm done” actions.
- No child-facing external links.

### Parent experience
- Conventional responsive web UI.
- Clear preview and safety information.
- Profile, privacy, and progress controls.

### Hybrid interaction
Each mission supports:
1. Visible instruction.
2. Optional spoken instruction.
3. Touch confirmation.
4. Optional constrained voice command.

Voice is never the only completion method.

## 10. Activity safety requirements
Every activity must declare:
- Age band.
- Supervision level.
- Indoor/outdoor setting.
- Required materials.
- Physical intensity.
- Hazards and exclusions.
- Start/stop instructions.
- Skip/stop path.
- Accessibility alternatives where practical.

Never encourage children to approach strangers, disclose personal information, leave supervised areas, or interact with roads, deep water, dangerous tools, or hazardous substances. Editorial and safety review is required before publication.
