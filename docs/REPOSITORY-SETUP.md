# Repository Setup

## 1. Repositories

### Public: `adventure-buddy`
Contains PWA, core API, generic adventure engine, public schemas/contracts, public demo pack, docs, tests, Docker setup, CI, and contribution guidance.

### Private: `adventure-buddy-content`
Contains production packs, storylines, dialogue, character definitions, original images/Lottie/audio/sound effects, editorial source material, and release manifests.

Never put private content in the public repository, even temporarily.

## 2. Tooling
- Node.js LTS available at project bootstrap.
- pnpm workspaces.
- TypeScript strict mode.
- React + Vite.
- Fastify.
- PostgreSQL.
- Drizzle ORM and migrations.
- Zod.
- Tailwind CSS.
- Vitest and Playwright.
- ESLint and Prettier.
- Docker Compose.
- GitHub Actions.

Pin versions in manifests and lockfiles. Claude must verify supported versions at implementation time rather than assume versions from this planning document.

## 3. Monorepo structure

```text
apps/
  web/
  api/
packages/
  contracts/
  adventure-engine/
  content-provider/
  database/
  config/
  test-fixtures/
examples/
  demo-content/
docs/
scripts/
infra/docker/
.github/workflows/
```

## 4. Bootstrap sequence
1. Create public GitHub repository.
2. Add Apache-2.0 code license and proprietary-content exclusion notice.
3. Initialize pnpm workspace and strict TypeScript config.
4. Create web and API skeletons.
5. Create shared contracts package.
6. Add PostgreSQL Docker Compose service.
7. Add health endpoint and DB connectivity check.
8. Add lint, typecheck, unit-test, and build scripts.
9. Add GitHub Actions for pull requests.
10. Add independently authored public demo content.
11. Verify clean clone runs without private repository access.

## 5. Environment configuration
Commit `.env.example` with safe placeholders only. Expected variable categories:
- `NODE_ENV`
- `WEB_ORIGIN`
- `API_PORT`
- `DATABASE_URL`
- `AUTH_SECRET` or identity-provider configuration
- `CONTENT_PROVIDER`
- `PRIVATE_CONTENT_PATH` (development only)
- `PRIVATE_MEDIA_BUCKET`
- `OBJECT_STORAGE_ENDPOINT`
- `OBJECT_STORAGE_REGION`
- `OBJECT_STORAGE_ACCESS_KEY`
- `OBJECT_STORAGE_SECRET_KEY`

Do not commit `.env`, credentials, private pack files, or production media.

## 6. Git hygiene
Suggested `.gitignore` entries:
```gitignore
.env
.env.*
!.env.example
.private-content/
private-content/
local-assets/
*.pem
*.key
coverage/
playwright-report/
test-results/
dist/
node_modules/
```

Do not rely on `.gitignore` as the only protection. Add CI checks and review staged files before commit.

## 7. Pull request checks
- Install from lockfile.
- Formatting/lint.
- Typecheck.
- Unit tests.
- Integration tests.
- Build.
- Secret scanning.
- Dependency vulnerability scan.
- Check for forbidden private-content paths/patterns.

## 8. Public demo content
Create a new, simple, original demo adventure with non-proprietary placeholder characters and assets. Do not copy the original Dragon/Pirate/Space scenario content or original artwork into the public demo. (The app's dragon companion is part of the app, not the demo pack; see `CONTENT-NOTICE.md`.)
