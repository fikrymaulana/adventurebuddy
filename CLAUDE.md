# Claude Code Instructions — Adventure Buddy 2.0

Read `README.md`, `AGENTS.md`, and the relevant documents in `docs/` before making changes.

## Product context
Adventure Buddy is a child-focused PWA that uses voice, visuals, and touch to guide children approximately 4–8 through safe real-world activities. The device is a guide, not the activity.

## Confirmed decisions
- PWA
- Hybrid voice/visual/touch
- Proprietary content delivered server-side
- Product redesign from scratch
- Claude Code is the primary coding agent
- Node.js + TypeScript backend
- Proposed stack: React/Vite, Fastify, PostgreSQL, Drizzle, Zod, Tailwind, Vitest, Playwright

## Non-negotiable boundaries
1. Public repository must not contain proprietary scenarios, dialogue, production character definitions, original private assets, credentials, or private repository references. One owner-approved exception (2026-12-19): the dragon companion drawing in `apps/web/src/child/components/DragonArt.tsx`, all rights reserved (see `CONTENT-NOTICE.md`). Stories, dialogue, and recordings remain private.
2. The browser must never receive the full private scenario graph. Return only the current interaction DTO.
3. The server owns authoritative session state and transition decisions.
4. Client submits commands/intent, never arbitrary next-node IDs, rewards, or scores.
5. Content definitions are data, never executable code. No eval, scripts, or dynamic code execution.
6. No open-ended AI chat with children in MVP.
7. No advertising SDKs, behavioral tracking, GPS, continuous audio recording, or unnecessary child data.
8. Voice is optional. Every critical action must have a touch/visual alternative.
9. Physical activities require safety metadata and skip/stop paths.
10. Do not deploy, publish, push, delete data, or perform destructive migrations without explicit approval.

## Engineering rules
- TypeScript strict mode.
- Runtime validation at external boundaries.
- Keep the adventure engine independent of HTTP/database/storage.
- Use migrations for schema changes.
- Add tests for behavior and authorization.
- Keep changes small and reviewable.
- Avoid adding dependencies without explaining the need.
- Do not silently change API contracts or architecture decisions.
- Use the package manager and lockfile already selected.
- Do not claim tests pass unless you ran them.

## Required workflow
Before coding:
1. Read relevant docs.
2. Inspect the current repository.
3. Summarize assumptions and propose a small plan.
4. Wait for approval for broad or destructive changes.

After coding:
1. Run relevant tests, lint, typecheck, and build.
2. Report changed files and exact commands/results.
3. List remaining risks and TODOs.
4. Identify any product or architecture decisions needing owner input.

## Content safety
Do not invent or publish proprietary Adventure Buddy storylines/assets. Use only the public demo content authored for the open-source repository. Never add unsafe activities or ask children to approach strangers, disclose personal data, leave supervised areas, or interact with roads, deep water, dangerous tools, or hazardous substances.
