# ADR 0001 — Fastify as the HTTP framework

- Status: Accepted
- Date: 2026-12-13

## Context

`docs/ARCHITECTURE.md` proposes Fastify, with Express as an alternative, and asks for a recorded
decision. The owner confirmed a Node.js + TypeScript backend and considered and rejected a Rust
backend for the MVP (I/O-bound workload; shared TypeScript/Zod contracts between web and API are a
key safety boundary).

## Decision

Use Fastify 5 in a modular monolith (`apps/api`).

## Consequences

- First-class TypeScript types, plugin encapsulation, fast JSON serialisation, built-in Pino logging.
- `fastify.inject` allows HTTP tests without binding ports.
- Security plugins come from the `@fastify/*` ecosystem (helmet now; cookie and rate-limit later).
- Zod schemas from `@adventure-buddy/contracts` validate requests and responses. A Fastify Zod type
  provider and OpenAPI generation will be added when the first non-trivial routes land (Phase 2).
