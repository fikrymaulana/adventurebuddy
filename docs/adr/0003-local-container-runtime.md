# ADR 0003 — Local container runtime

- Status: Accepted
- Date: 2026-12-13

## Context

The documents assume Docker Compose. The development machine uses Podman (installed via Homebrew,
with `docker-compose` as the compose provider). CI runs on GitHub-hosted runners with Docker.

## Decision

- Keep a standard Compose file at `infra/docker/compose.yaml`, compatible with both runtimes.
- Run it through `scripts/src/compose.ts`, which uses `podman compose`, `docker compose` or
  `docker-compose` (whichever works first), or `$CONTAINER_COMPOSE` if set.
- Use fully qualified image names (`docker.io/library/...`) so Podman needs no short-name config.
- Bind PostgreSQL to `127.0.0.1` only. The compose password is a local-only placeholder.

## Consequences

Contributors can use Podman, Docker Desktop, or any compatible runtime without changing files.
