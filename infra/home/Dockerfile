# Images for the home server (ADR 0009). Build context: the repository root.
#   api  Node API, also used to run migrations and content commands
#   web  Caddy serving the built PWA and forwarding /api/*
# Neither image contains secrets or private content.

FROM docker.io/library/node:26.15.1-trixie-slim AS build
WORKDIR /repo
# Same version as `packageManager` in package.json.
RUN npm install --global pnpm@12.29.0
# Dependencies first, so they are downloaded again only when the lockfile changes.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch
COPY tsconfig.json vitest.shared.ts ./
COPY packages packages
COPY apps apps
COPY scripts scripts
COPY examples examples
RUN pnpm install --offline --frozen-lockfile
# One package at a time: parallel compilers can exhaust a small machine's memory.
RUN pnpm -r --workspace-concurrency=1 build && pnpm check:bundle
# A self-contained copy of the API with production dependencies only.
RUN pnpm --filter @adventure-buddy/api deploy --legacy --prod /out/api

FROM docker.io/library/node:26.15.1-trixie-slim AS api
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /out/api ./
USER node
CMD ["node", "dist/server.js"]

FROM docker.io/library/caddy:2.11.9-alpine AS web
# Copying the binary drops its "bind low ports" capability, which would otherwise stop it starting
# with all capabilities removed. It listens on 8080, so it does not need it.
RUN cp /usr/bin/caddy /tmp/caddy && mv /tmp/caddy /usr/bin/caddy
COPY infra/home/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /repo/apps/web/dist /srv
USER 1000:1000
