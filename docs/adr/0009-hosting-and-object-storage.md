# ADR 0009 — Hosting for the personal MVP

- Status: Accepted
- Date: 2026-12-18

## Context

The MVP runs for **personal use only**, on the owner's own home server (Ubuntu, with Docker and
Tailscale already installed). It is not a public service. Production-grade hosting (managed databases, off-site backups,
multiple environments) is out of scope until that changes.

Even at this size, the code sets a few constraints:

- **HTTPS is required.**
  - Browsers only register service workers and offer PWA installs over HTTPS (or on `localhost`,
    which only covers the server itself). A tablet opening `http://<server-ip>` gets neither (ADR 0008).
  - With `NODE_ENV=production` the API sets `Secure` session cookies (ADR 0005), which browsers
    refuse over plain HTTP.
- **One origin.** The web app and `/api/` must share one origin, so something has to serve the
  static build and forward `/api/*` to the API.
- **PostgreSQL 18** (`uuidv7()`). The official image, already used locally (ADR 0003), provides it.
- **Content** is read from a directory or S3 (ADR 0007). A directory is enough here.

## Decision

### 1. Docker Compose on the home server, reachable over Tailscale only

```
tablet/phone ─ HTTPS (tailnet) ─ tailscale serve ─ Caddy (127.0.0.1) ─┬─ static PWA
                                                                      └─ /api/* → api ─┬─ postgres
                                                                                       └─ content (read-only)
```

- **`tailscale serve` provides HTTPS** with a trusted certificate for the server's tailnet name.
  Nothing is exposed to the internet: no router port forwarding, and no Tailscale Funnel.
- **It uses its own HTTPS port** (for example 8443), because the server already serves another app
  on 443. Existing `tailscale serve` routes must not be changed or reset.
- **Every device that plays needs the Tailscale app**, signed in to the tailnet or given access
  to the server by sharing.
- **Compose file, Dockerfile and `Caddyfile` in `infra/home/`,** with no hostnames or secrets:
  - `caddy` is the only service with a published port, bound to `127.0.0.1` so that only
    `tailscale serve` can reach it. It serves the web build over plain HTTP, forwards `/api/*`,
    and sets the cache and security headers (`sw.js` and `index.html` `no-cache`; `assets/*`
    immutable).
  - `api` and `postgres` are on an internal Docker network, with no published ports.
- **Settings:** `NODE_ENV=production`, `WEB_ORIGIN` set to the full tailnet address including the
  port, and `TRUST_PROXY=true`. These and the database password go in an environment file on the
  server, outside the repository.
- **Start-up:** `restart: unless-stopped`, so the app comes back after a reboot.

### 2. Content

`CONTENT_SOURCE=directory` with `CONTENT_ROOT` pointing at a folder on the server, outside the
repository, mounted read-only into the API. Use the public demo pack or your own private packs in
the ADR 0007 layout, then `pnpm content:publish`.

### 3. Data and backups

- The database lives in a named Docker volume on the server.
- A small script (`infra/home/backup.sh`) writes a `pg_dump` to a folder you choose. Point it at a
  second drive and run it nightly with cron. It keeps the last 14 dumps.
- Restoring is a documented single command. Try it once, so you know it works.

### 4. Updates

To update: copy or pull the new code, then `./infra/home/compose.sh up -d --build --wait`.
Everything is built inside Docker, so the server needs neither Node nor pnpm. Migrations run
automatically before the API starts. Rebuilding every month or so also picks up security fixes in
the base images.

## Consequences

- Almost no running cost or effort, and nothing is reachable from the public internet.
- Each device needs the Tailscale app. In return, certificates are trusted without any setup, and
  the app also works away from home.
- Browsers share cookies between ports on one hostname, so this app and the other one on the
  server receive each other's cookies. Both belong to the owner, so this is acceptable here.
- No redundancy: if the server is off, the app is off, which is fine for personal use.
- The code stays deployable elsewhere. The containers, configuration through environment
  variables and the S3 content path all still apply.
- **Revisit this ADR before anyone outside the household uses the app.** At that point it needs a
  proper host, off-site encrypted backups, server hardening and a data processing agreement. (An
  earlier draft of this ADR covered those options.)
- ADR 0007 stays "Accepted (provisional)" until real hosting is chosen.

## Owner decisions

1. Devices reach the server over Tailscale (chosen 2026-12-18).
2. The server runs Ubuntu, so the nightly backup uses a systemd timer or cron.
