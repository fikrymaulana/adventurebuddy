# Acceptance Test Plan

## 1. Parent/account
- Parent can register/sign in/out.
- Invalid credentials and rate limits behave safely.
- Parent can create, edit, and delete child profiles.
- Parent A cannot access Parent B's child/profile/session IDs.
- Account deletion and retention behavior are documented and tested.

## 2. Catalogue/content
- Only published and authorized adventures are listed.
- Parent preview includes activity and supervision metadata.
- Catalogue endpoint does not expose graph, dialogue branches, private asset index, or unreleased content.
- Missing/withdrawn content returns a safe error.

## 3. Adventure engine
- Valid command advances expected state.
- Invalid command is rejected.
- Client-supplied next-node/reward/score fields are ignored or rejected.
- Conditional branches resolve deterministically.
- Unreachable nodes and invalid references are caught by content validation.
- Every interaction type has a renderer.
- Every physical activity has a stop/skip path.

## 4. Session reliability
- Session start pins content version.
- Duplicate idempotency key does not duplicate transition/reward.
- Stale session version returns conflict and current recoverable state.
- Resume returns current interaction.
- Expired/abandoned/completed sessions cannot accept normal commands.
- Content withdrawal follows defined policy.

## 5. Child experience
- Child can complete public demo using touch only.
- Audio can be replayed, paused, and muted.
- No microphone permission is required for MVP.
- Visual instruction accompanies audio.
- Large controls work on mobile/tablet.
- Pause, repeat, stop, and exit are clear.
- No external navigation is available in child mode.
- Reduced-motion preference is respected.

## 6. PWA/offline
- App shell loads after first successful visit where supported.
- Offline state is clearly communicated.
- No private API payloads are cached by default.
- Offline actions do not advance authoritative session state.
- Reconnection allows safe resume.

## 7. IP and release security
- Public repository contains only public demo content.
- Public build does not contain production scenario graph or private asset manifest.
- No credentials in Git history or build artifacts.
- Private storage is not publicly readable.
- API returns only current interaction and necessary media access.
- Source maps and logs do not expose private content.

## 8. Release gates
Do not release until:
- All critical/high security findings are resolved.
- Parent ownership checks pass.
- Session integrity tests pass.
- Content validation and safety review are complete.
- Privacy/retention/deletion policy is approved.
- License and asset rights are reviewed.
- Backup and restore are tested.
- Staging smoke tests pass.
