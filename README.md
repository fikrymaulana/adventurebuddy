# Adventure Buddy 2.0

Turning screen time into real-world exploration. A character-led PWA that guides children
(approximately 4–8) through safe real-world activities using voice, visuals, and touch.

## Confirmed product decisions

- Platform: responsive Progressive Web App (PWA)
- Child interaction: hybrid voice, visual, and touch
- Proprietary content: server-side delivery
- Scope: redesign, not a direct port of the hackathon MVP
- Primary coding agent: Claude Code
- Backend: Node.js + TypeScript

## Core boundary

The public repository contains the reusable application, engine, schemas, and a separately authored
demo pack. The private repository contains proprietary storylines, dialogue, character definitions,
original artwork, animations, and audio. Production scenarios are evaluated on the server; the
browser receives only the current interaction. The dragon companion's drawing is the one exception:
it is in this repository but not open source. See `CONTENT-NOTICE.md`.

## Quickstart

Requirements: Node.js 26 (`nvm use` reads `.nvmrc`), pnpm 12 (switches to the pinned version
automatically), and Podman or Docker with Compose.

```bash
nvm use
pnpm install
cp .env.example .env
pnpm db:up          # PostgreSQL 18 on 127.0.0.1:5432 (POSTGRES_HOST_PORT to change)
pnpm db:migrate     # create the tables
pnpm content:publish  # add the public demo adventure to the local catalogue
pnpm dev            # API on http://127.0.0.1:3000, web on http://127.0.0.1:5173
```

Open http://127.0.0.1:5173 and press **I'm Bored!** to start immediately.
By default the public demo is available. With a configured guest catalogue, each new start
randomly selects an eligible adventure and avoids the previous one whenever possible. Hold
the grown-up button and choose **Ages 6–8** to include older activities until reload.
Guests can resume their temporary session. After the second completed adventure a grown-up can
hold to sign in or register. Play remains available without an account.
For saved history and preferences, hold the grown-up button, sign in, add a profile and choose
**Start child mode**. Guest play is separate from profile history.
If port 3000 is taken, set `API_PORT` and `API_PROXY_TARGET` to another port.

No private content, credentials, or private repository access is required.

## Commands

| Command                                              | Purpose                                                                                                                              |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `pnpm dev`                                           | Run API and web dev servers                                                                                                          |
| `pnpm build`                                         | Build all packages and apps                                                                                                          |
| `pnpm lint` / `pnpm format:check` / `pnpm typecheck` | Static checks                                                                                                                        |
| `pnpm test`                                          | Unit tests (no database needed)                                                                                                      |
| `pnpm test:integration`                              | Tests against PostgreSQL (`pnpm db:up` first)                                                                                        |
| `pnpm test:e2e`                                      | Playwright tests: flows, accessibility (axe) and the PWA against the production build (`pnpm exec playwright install chromium` once) |
| `pnpm check:bundle`                                  | Fail if any pack text appears in the built web app (after `pnpm build`)                                                              |
| `node apps/web/build/generate-icons.ts`              | Regenerate the PWA icons from `apps/web/build/icon.svg` (placeholder art)                                                            |
| `pnpm check:content`                                 | Block private content markers, keys, and secrets                                                                                     |
| `pnpm content:validate [dir]`                        | Validate content packs (default: `examples/demo-content`)                                                                            |
| `pnpm content:publish [key@version]`                 | Verify and publish pack versions from the content source to the catalogue                                                            |
| `pnpm content:withdraw key@version`                  | Withdraw a version: no new sessions; open ones end                                                                                   |
| `pnpm db:migrate`                                    | Apply committed migrations to `DATABASE_URL`                                                                                         |
| `pnpm db:generate`                                   | Generate a migration after changing `packages/database/src/schema`                                                                   |
| `pnpm db:up` / `db:down` / `db:reset` / `db:logs`    | Local database (`db:reset` deletes local data)                                                                                       |

## Repository layout

```text
apps/api                 Fastify API: parent auth, child profiles, catalogue, adventure sessions
apps/web                 React + Vite + Tailwind PWA: parent area and child-mode player
packages/config          Shared TypeScript configuration
packages/adventure-engine  Pack schema, validator and deterministic engine (no I/O)
packages/content-provider  Loads and validates packs from a directory
packages/contracts       Zod schemas shared by web and API
packages/database        Drizzle schema, SQL migrations, repositories
scripts                  Compose wrapper and forbidden-content check
infra/docker             Local PostgreSQL via Compose
infra/home               Home server setup: images, Compose, backups (ADR 0009)
e2e                      Playwright tests
examples/demo-content    Public demo pack (colour-hunt), checked by `pnpm content:validate`
docs                     Product, architecture, and ADRs (docs/adr)
```

## Documents

- `docs/PRODUCT-SPECIFICATION.md` — vision, users, journeys, MVP requirements.
- `docs/ARCHITECTURE.md` — system boundaries, runtime flows, API and data model.
- `docs/CONTENT-AND-ADVENTURE-ENGINE.md` — content contracts and deterministic engine.
- `docs/SECURITY-PRIVACY.md` — IP separation, child privacy, security controls.
- `docs/REPOSITORY-SETUP.md` — monorepo structure and development setup.
- `docs/PHASED-AI-CODING-PLAN.md` — staged implementation instructions for Claude Code.
- `docs/ACCEPTANCE-TEST-PLAN.md` — quality gates and release checklist.
- `docs/child-experience-redesign-plan.md` — the child experience: decisions, audits and limits.
- `docs/adr/` — architecture decision records.
- `infra/home/README.md` — running it on a home server.
- `CLAUDE.md` and `AGENTS.md` — persistent coding-agent instructions.

This is a proposed baseline. Validate legal, privacy, hosting, and operational requirements before
production.

## Licence

Code: Apache-2.0 (`LICENSE`), except the dragon companion, which is © Adventure Buddy, all rights
reserved. Proprietary Adventure Buddy content is not part of this repository
and is not covered by this licence (`CONTENT-NOTICE.md`).
