# ADR 0002 — Toolchain and version baseline

- Status: Accepted
- Date: 2026-12-13 (versions verified against the npm registry, nodejs.org and postgresql.org)

## Decision

| Tool                    | Version                    | Reason                                                                                                                                   |
| ----------------------- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Node.js                 | 26 (Active LTS, `.nvmrc`)  | Node 24 entered maintenance on 2026-10-20                                                                                                |
| pnpm                    | 12.29.0 (`packageManager`) | Workspaces, strict dependency isolation                                                                                                  |
| TypeScript              | 6.0.3                      | typescript-eslint 8.x supports `<6.1`; TypeScript 7.0 (native compiler) is not yet supported for type-aware linting. Revisit when it is. |
| PostgreSQL              | 18.7                       | 19.0 was released 2026-11-19; wait for the first patch releases                                                                          |
| Vite / React / Tailwind | 8.4 / 19.3 / 4.3           | Current stable                                                                                                                           |
| Fastify / Zod           | 5.12 / 4.6                 | Current stable                                                                                                                           |
| Vitest / Playwright     | 5.1 / 1.66                 | Current stable                                                                                                                           |
| ESLint / Prettier       | 10.16 / 3.10               | Flat config, type-aware rules                                                                                                            |

Deferred: Drizzle ORM (0.45 stable vs 1.0 release candidate) is chosen in Phase 2.

## Conventions

- **Exact versions** (`savePrefix: ''`) and a committed lockfile.
- **Supply-chain delay:** `minimumReleaseAge: 1440` — pnpm does not install versions published less
  than one day ago.
- **No Turborepo** at this size; `pnpm -r` is enough.
- **TypeScript without a build step in development.** Node 26 runs `.ts` files directly (type
  stripping), so code uses erasable syntax only (`erasableSyntaxOnly`) and `.ts` import extensions,
  rewritten to `.js` on build. No `tsx`/`ts-node` dependency.
- **Workspace packages expose source** through the `@adventure-buddy/source` export condition, used
  by the API dev server (`--conditions`), Vite, Vitest and TypeScript (`customConditions`).
  Production builds resolve `default` → compiled `dist/`.
- **Environment files** are loaded with Node's `--env-file-if-exists`; no `dotenv` dependency.
