# Security, Privacy, and Proprietary Content

## 1. Objectives
- Protect parent accounts and child profile data.
- Prevent cross-family access.
- Keep scenario graphs and unreleased content server-side.
- Prevent client manipulation of transitions and rewards.
- Minimize collection and retention of child data.
- Keep private assets out of public builds and repositories.

## 2. Threat model and controls

| Threat | Control |
|---|---|
| User changes child/session IDs | Verify ownership on every request |
| Client submits arbitrary next node | Accept commands; resolve transitions server-side |
| Content enumeration | Catalogue allowlist, authorization, rate limiting |
| Media URL sharing | Short expiry and narrow scope |
| Private content committed accidentally | Separate repo, ignore rules, CI scans |
| Browser cache leaks scenario | No-store/private headers for sensitive API responses |
| Duplicate command duplicates reward | Idempotency and transaction |
| Stale client overwrites state | Optimistic concurrency/session version |
| Account takeover | Secure auth, rate limits, revocation, recovery |
| Malicious content file | Strict schema; no executable content |
| XSS from content | Output encoding, CSP, safe rendering |
| Dependency compromise | Lockfile, dependency scanning, minimal dependencies |

## 3. Content confidentiality
Server-side delivery reduces bulk extraction but cannot prevent copying content legitimately rendered or played on a device.

- Never send full scenario graphs.
- Send only current interaction.
- Keep unreached branches and future dialogue on server.
- Never expose storage credentials.
- Use short-lived scoped media access.
- Avoid public asset indexes and descriptive internal filenames.
- Keep source files and original masters private.
- Treat all delivered text/images/audio as potentially copyable.

## 4. Repository protection
- No private submodule or private remote reference in public repo.
- Separate access control for private content repo.
- Private media directory outside public repo.
- Ignore local private-content mount.
- Scan for secrets and forbidden private content patterns.
- Review screenshots, recordings, source maps, and release bundles.
- Never put proprietary content in public issues or pull requests.

## 5. Child privacy
MVP should collect only parent account data, child nickname, broad age band, and minimal completion records.

Avoid exact birth date unless necessary, precise location, continuous audio, raw voice recordings/transcripts, advertising identifiers, public profiles, social graphs, and unnecessary analytics.

Provide parent-facing explanations, profile/account deletion, and documented retention rules.

Before launch, assess applicable laws based on target markets and user locations. This may include child privacy, consent, data protection, cookies, and consumer protection. Obtain qualified legal review; this document is not legal advice.

## 6. Voice and microphone
- Audio playback is the default voice feature.
- Microphone access is optional and user-initiated.
- Explain microphone use to parent.
- Never record continuously.
- Prefer constrained commands.
- Disclose third-party speech processing, retention, and processing location.
- Always provide touch alternatives.

## 7. Activity safety
Every activity declares age suitability, supervision, environment/materials, hazards, stop/cancel, skip path, and editorial approval.

Never encourage approaching strangers, sharing personal information, leaving supervised areas, or interacting with roads, deep water, dangerous tools, or hazardous substances.

## 8. Operations
- Separate dev/staging/prod.
- Store secrets in deployment secret manager.
- Restrict production DB/content access.
- Back up PostgreSQL and test restoration.
- Define incident response and content takedown.
- Avoid logging sensitive child content.
