# ADR 0005 — Parent authentication and session strategy

- Status: Accepted
- Date: 2026-12-17

## Context

FR-01 requires parent registration, login, logout, recovery, account deletion, secure session
management and authentication rate limits. Only parents authenticate; children never have
credentials. The web app and API share one origin (Vite proxies `/api`; production will use a
reverse proxy), so the browser never makes cross-origin API calls. `users.password_hash` already
exists (ADR 0004).

## Decision

### Sessions: server-side, opaque cookie (not JWT)

- On login, generate 32 random bytes. The browser gets the token in a cookie; the database stores
  only its SHA-256 hash in a new `auth_sessions` table (`user_id`, `token_hash`, `created_at`,
  `last_seen_at`, `expires_at`, `revoked_at`). No IP address or user agent is stored.
- Cookie: `HttpOnly`, `SameSite=Lax`, `Path=/`; `Secure` and the `__Host-` name prefix outside
  local development.
- Expiry: 7 days idle, 30 days absolute. A new token is issued at every login (prevents session
  fixation).
- Revocation: logout revokes the current session; password change and account deletion revoke
  all of the parent's sessions.
- Why not JWT: tokens cannot be revoked before they expire without a server-side list anyway, and
  a stolen token in browser storage is exposed to XSS. Cookies plus a session table are simpler
  and revocable.
- **API contract change:** `POST /api/v1/auth/refresh` (ARCHITECTURE §6) is no longer needed and
  is dropped.

### Cross-site request forgery

No CSRF token. Instead, three checks on every state-changing request (`POST`, `PATCH`, `DELETE`):

1. `SameSite=Lax` cookie.
2. The `Origin` header must match the configured `WEB_ORIGIN`; requests without one are rejected.
3. Bodies must be `application/json` (not sendable by a plain HTML form).

### Passwords

- **argon2id via Node 26's built-in `crypto.argon2`**: no new dependency. Parameters follow OWASP
  guidance (19 MiB memory, 2 iterations, parallelism 1), stored as a PHC string so they can be
  raised later. Fallback if the built-in proves unsuitable: `@node-rs/argon2`, which uses
  prebuilt binaries and has no install script.
- 10–128 characters. No composition rules; no third-party breached-password lookup (it would
  send data to an outside service).
- Login does a dummy hash when the email is unknown, and returns one generic error for every
  failure, so it does not reveal which emails have accounts.

### Rate limits

`@fastify/rate-limit` on register, login and (later) recovery, keyed by IP and by normalised
email. The in-memory store is enough for one API instance; more than one needs a shared store.

### Re-authentication

Deleting the account or changing the password requires the current password, even with a valid
session (a child holding the parent's device cannot do either).

## Scope for Phase 3

- In: register, login, logout, `GET /auth/me`, password change, account deletion; child profile
  CRUD; Fastify Zod type provider; cross-account and CSRF tests.
- Out until an email provider is chosen: password recovery and email verification.

## New dependencies

`@fastify/cookie` and `@fastify/rate-limit`, both already expected by ADR 0001.

## Owner decisions (approved 2026-12-17)

1. Cookie sessions over JWT; `/auth/refresh` is dropped.
2. Session lifetimes: 7 days idle, 30 days absolute.
3. Phase 3 ships without password recovery; it follows once an email provider is chosen.
4. Email verification at registration is deferred with recovery, to be decided with the email
   provider before launch.
