# ADR 0008 — PWA caching boundaries and offline behaviour

- Status: Accepted
- Date: 2026-12-17

## Context

Phase 8 makes the web app an installable PWA. The product specification and architecture set the
limits:

- installable on supported browsers;
- cache only the application shell and non-sensitive static files;
- never cache authenticated API responses, scenario payloads or private audio by default;
- show offline state clearly, and never advance a session while offline.

The server already sends `no-store` on every API response, and `private, no-store` on media.
The player already keeps the last state the server confirmed, and retries a lost command with the
same idempotency key.

This ADR decides five things:

- what the service worker may store;
- how it is built and updated;
- how the app behaves offline;
- what the manifest and install prompt look like;
- how all of this is tested.

## Decision

### 1. An allowlist cache that holds the shell only

- The service worker caches exactly the files of one build:
  - `index.html`;
  - the hashed JS and CSS bundles;
  - the web manifest;
  - icons and favicon;
  - fonts, if any are added.
- A small Vite plugin writes this list into the service worker at build time, along with a build
  id. Nothing is added to the cache at runtime.
- **It never handles `/api/` requests.** Every request under `/api/` goes straight to the network,
  untouched, including media, auth and the session API. A cached API response therefore cannot
  exist, whatever headers a route sends.
- Other requests:
  - Page navigations go network-first. Offline, they fall back to the cached `index.html`.
  - Requests for files on the allowlist are served from the cache.
  - Everything else goes to the network.
- **The public demo has no media**, so there are no public demo assets to cache. If the demo gains
  media, it is still served through the session API and stays uncached.
- The service worker is handwritten, about 80 lines, and has no runtime dependencies. Workbox and
  `vite-plugin-pwa` would add a large dependency tree for behaviour that is mostly _not caching_.

### 2. Updates never interrupt an adventure

- Each build has its own cache name, and old caches are deleted when the new worker activates.
- A new service worker waits rather than taking over immediately. It is activated by a message
  from the app, which the app only sends while the parent area is showing, never during child
  mode. Otherwise the new version takes over on the next launch.
- The parent area shows "A new version is ready", with a button to reload.
- The service worker is registered only in production builds, never by the Vite dev server, so
  development never runs stale code.

### 3. Offline behaviour

- The app watches `navigator.onLine` and the `online` and `offline` events. It also treats any
  failed request as a sign it may be offline.
- **Parent area offline:** a banner says "You're offline. Changes can't be saved until you're
  back online." Forms stay visible but cannot be sent.
- **Player offline:**
  - The current step stays on screen, from the last state the server confirmed.
  - Its buttons are disabled.
  - A calm message says "Waiting for the internet… Your place is saved."
  - Pause and Stop stay visible, and are sent once the connection is back.
- **Back online:** the player first re-reads the session. If a command was lost, it then resends
  that command once, automatically, with the same idempotency key. This is safe because the server
  applies it at most once (Phase 5).
- No command is ever queued for later, and the app never shows a step the server has not
  confirmed.
- After a reload while offline, the cached shell loads. It shows an offline screen ("Adventure
  Buddy needs the internet to start. Ask a grown-up to check the Wi-Fi.") instead of a broken
  page, and the screen retries when the connection returns.

### 4. Manifest and installing

- **Manifest:**
  - `name` "Adventure Buddy", `short_name` "Adventure Buddy";
  - `start_url` and `scope` both `/`; `display` `standalone`; `orientation` `any`;
  - `theme_color` and `background_color` matching the app;
  - no `related_applications`.
- **Icons:** 192 px and 512 px PNGs, plus a maskable 512 px PNG. All are generated from one
  original SVG placeholder (simple shapes, no brand assets), with a script so they can be
  regenerated when final artwork exists.
- **Install prompt:**
  - Never in child mode.
  - The parent area shows an "Install app" button only when the browser offers installation
    (`beforeinstallprompt`).
  - On iOS, where that event does not exist, the parent area shows a one-line "Share → Add to Home
    Screen" hint. It is dismissible and remembered in `localStorage`, which stores no personal
    data.
- **Viewport:** standalone mode respects safe areas (`viewport-fit=cover` is already set), and
  child mode fills the screen.

### 5. Accessibility basics (this phase's other half)

- Every control can be reached and used with a keyboard, with a visible focus ring. Child-mode
  touch targets are at least 64 px.
- Text contrast meets WCAG AA (4.5:1), checked automatically in the browser tests with
  `@axe-core/playwright`. This is a dev-only dependency.
- Motion respects reduced-motion settings (already done in Phase 6).
- Status changes are announced through `aria-live` regions: offline, retry, step changes.

### 6. Tests

- **Preview build:** Playwright gets a new project that runs against the production build
  (`vite preview`), so the real service worker is installed. It checks that:
  - the cache holds exactly the allowlisted shell files, with nothing under `/api/`;
  - the parent area shows the offline banner when the browser goes offline;
  - the player cannot advance while offline, and resumes on the same step once back online;
  - a command lost to a dropped connection is applied exactly once after reconnecting;
  - a reload while offline shows the offline screen;
  - the axe checks pass on the parent area, child mode, and each step type.
- **Unit tests:** the service worker's routing rules (handled, cached, or always network) are a
  pure function with its own unit tests.

## Consequences

- Nothing about a child, a session or adventure content is ever stored on the device by the app.
  The only browser storage is the iOS hint's dismissed flag.
- Starting the app offline shows an offline screen, not an adventure. A device with poor
  connectivity cannot play, which is the intended trade-off for server-owned sessions.
- Browser tests need a production build, which adds roughly 30 seconds to CI.
- The handwritten service worker is ours to maintain; the routing unit tests keep it honest.

## Owner decisions (accepted 2026-12-17)

1. Handwritten service worker with no runtime dependencies.
2. A new version takes over only from the parent area or on the next launch, never mid-adventure.
3. After reconnecting, a lost command is resent once automatically with the same idempotency key.
4. Generated placeholder icons now, replaced by final artwork later.
5. `@axe-core/playwright` is added as a dev dependency for accessibility checks.
