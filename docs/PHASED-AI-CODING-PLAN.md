# Phased AI Coding Plan — Claude Code

## 1. Working model

Claude Code is the primary implementation agent. The human product owner approves scope, architecture decisions, safety-sensitive content, and merges.

Use short, reviewable tasks. Do not ask Claude to build the entire product in one prompt.

For every phase:
1. Read relevant docs.
2. Inspect the current repository and report assumptions.
3. Propose a small plan.
4. Implement only the approved scope.
5. Run relevant tests and checks.
6. Report changed files, commands, results, risks, and remaining work.
7. Do not silently change architecture or product requirements.

## 2. Phase 0 — Product and architecture baseline
Deliverables:
- Reviewed product specification.
- ADRs for framework, auth, content format, media, hosting, offline.
- Initial UX flow diagrams or low-fidelity wireframes.
- Explicit open-question register.

Exit criteria:
- Product owner approves MVP boundaries.
- No unresolved decision blocks the foundation.

## 3. Phase 1 — Repository foundation
Tasks:
- Initialize pnpm workspace.
- Create React/Vite web app and Fastify API.
- Add strict TypeScript, lint, format, test scripts.
- Add PostgreSQL Compose service.
- Add config and environment validation.
- Add health/readiness endpoints.
- Add CI workflow.

Exit criteria:
- Clean clone starts locally using documented steps.
- CI passes.
- No private content or credentials required.

## 4. Phase 2 — Contracts and persistence
Tasks:
- Define Zod API contracts.
- Implement Drizzle schema and migrations.
- Create users, child profiles, catalogue metadata, sessions, events, completions, publications.
- Add repository/data-access layer.
- Add test database strategy.

Exit criteria:
- Migrations apply from empty database.
- Ownership constraints and indexes are tested.
- No scenario graph is stored in client-facing catalogue records.

## 5. Phase 3 — Authentication and parent experience
Tasks:
- Implement secure parent authentication.
- Implement profile CRUD and authorization.
- Build parent dashboard shell.
- Add profile deletion flow.
- Add security tests for cross-account access.

Exit criteria:
- Parent can sign in and manage profiles.
- Cross-family access tests fail safely.
- Session cookies/tokens and CSRF strategy are documented.

## 6. Phase 4 — Public demo content and engine
Tasks:
- Define public content schema.
- Build deterministic engine as a framework-independent package.
- Implement demo content provider.
- Implement validator for graph references and interaction types.
- Implement command validation and transitions.
- Add simulation and property-oriented tests.

Exit criteria:
- Demo adventure runs end-to-end.
- Invalid commands cannot advance state.
- Engine tests do not require HTTP or database.

## 7. Phase 5 — Session API
Tasks:
- Start/resume/pause/abandon sessions.
- Command endpoint with idempotency and optimistic concurrency.
- Persist state and events transactionally.
- Return only current interaction DTO.
- Add session expiry and error handling.

Exit criteria:
- Replay and duplicate command tests pass.
- Client cannot submit arbitrary next node or reward.
- Resume uses pinned content version.

## 8. Phase 6 — Child-facing PWA
Tasks:
- Build child profile selector.
- Build adventure catalogue cards.
- Build full-screen adventure player.
- Build generic renderers for dialogue, choice, activity, observation, question, reward, completion.
- Add voice playback and touch fallback.
- Add pause/repeat/stop controls.
- Add responsive and reduced-motion behavior.

Exit criteria:
- A child can complete the public demo using touch only.
- Audio is optional and replayable.
- No external links or parent account controls in child mode.

## 9. Phase 7 — Private content integration
Tasks:
- Implement private content provider adapter.
- Support local ignored mount for development.
- Support private object storage in staging/production.
- Pin sessions to immutable pack versions.
- Deliver only current interaction and needed media.
- Add pack withdrawal behavior.

Exit criteria:
- Public repo works without private repo access.
- Production scenarios are not included in frontend bundle or public artifacts.
- Tests verify that full graphs and unreached branches are not returned.

## 10. Phase 8 — PWA, resilience, and accessibility
Tasks:
- Manifest, icons, install prompt UX.
- Service worker with explicit cache allowlist.
- Offline detection and safe pause/retry.
- Keyboard/screen-reader basics, large touch targets, contrast, reduced motion.
- Test mobile/tablet viewport behavior.

Exit criteria:
- Offline behavior never falsely advances session.
- Authenticated/private responses are not cached by default.
- Core child flow remains usable without microphone.

## 11. Phase 9 — Hardening and release
Tasks:
- Threat-model review.
- Authorization and rate-limit tests.
- Dependency and secret scans.
- Backup/restore exercise.
- Content validation and safety editorial workflow.
- Privacy/retention/deletion review.
- License and third-party asset audit.
- Documentation and contribution guide.
- Staging deployment and smoke tests.

Exit criteria:
- All acceptance tests pass.
- No private content or credentials in public repo/artifacts.
- Parent privacy and deletion flows verified.
- Operational rollback and content takedown procedures documented.

## 12. Prompt templates

### Planning a task
“Read `CLAUDE.md`, `AGENTS.md`, and the relevant docs. Inspect the current implementation. Do not edit files yet. Summarize the current state, propose the smallest implementation plan, list files likely to change, risks, and tests.”

### Implementing an approved task
“Implement only the approved plan. Follow the architecture and contracts. Do not introduce new dependencies or change public APIs without explaining why. Add tests. Run lint, typecheck, and relevant tests. Report exact results and any incomplete work.”

### Reviewing a change
“Review this diff for correctness, security, privacy, maintainability, test coverage, and adherence to the product/architecture docs. Prioritize concrete bugs. Do not modify files. Report findings by severity with file and line references.”

### Content boundary audit
“Inspect tracked files, build output, source maps, test fixtures, screenshots, and generated artifacts. Identify any proprietary adventure content, private media, credentials, or private repository references. Do not print secrets; report file paths and remediation.”

## 13. Rules for agent autonomy
- Do not deploy to production.
- Do not publish releases or push public commits without explicit approval.
- Do not access or modify private content unless the task specifically requires it.
- Do not invent proprietary storylines or assets as if they were approved product content.
- Do not add child-facing AI chat.
- Do not add analytics/advertising SDKs.
- Do not use arbitrary code execution in content definitions.
- Do not change architecture decisions silently.
- Ask before destructive migrations, deleting data, or changing licenses.
