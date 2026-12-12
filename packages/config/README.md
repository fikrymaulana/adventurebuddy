# @adventure-buddy/config

Shared TypeScript configuration.

- `tsconfig.base.json` — strict compiler options shared by every package.
- `tsconfig.node.json` — Node 26 packages (API, server-side libraries, scripts).
- `tsconfig.web.json` — browser code bundled by Vite.

Workspace packages expose their TypeScript source through the `@adventure-buddy/source`
export condition, so development, tests, and type checking never need a prior build.
Production builds resolve the `default` condition (compiled `dist/`).

ESLint and Prettier configuration live at the repository root.
