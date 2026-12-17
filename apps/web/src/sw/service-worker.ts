/**
 * The service worker (ADR 0008). Caches exactly this build's shell files and nothing else; never
 * handles /api/. Built as a classic script at /sw.js by the `serviceWorker` Vite plugin, which
 * replaces __SHELL_MANIFEST__ with the build's file list.
 */
import { routeRequest } from './routing.ts';

// Minimal service worker types: the app's DOM lib does not include the WebWorker lib.
interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}
interface MessageEventLike extends ExtendableEvent {
  data: unknown;
}
interface ServiceWorkerScope {
  location: Location;
  skipWaiting(): Promise<void>;
  clients: { claim(): Promise<void> };
  addEventListener(type: 'install' | 'activate', listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: 'fetch', listener: (event: FetchEvent) => void): void;
  addEventListener(type: 'message', listener: (event: MessageEventLike) => void): void;
}

declare const __SHELL_MANIFEST__: { version: string; files: string[] };

const scope = self as unknown as ServiceWorkerScope;
const PREFIX = 'adventure-buddy-shell-';
const CACHE = `${PREFIX}${__SHELL_MANIFEST__.version}`;
const SHELL = new Set(__SHELL_MANIFEST__.files);

scope.addEventListener('install', (event) => {
  // No skipWaiting here: a new version waits until the app says it is safe (ADR 0008 §2).
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll([...SHELL])));
});

scope.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith(PREFIX) && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => scope.clients.claim()),
  );
});

scope.addEventListener('message', (event) => {
  if (event.data === 'activate-update') void scope.skipWaiting();
});

scope.addEventListener('fetch', (event) => {
  const { request } = event;
  const route = routeRequest(
    { url: request.url, method: request.method, mode: request.mode, origin: scope.location.origin },
    SHELL,
  );
  if (route === 'network') return;
  if (route === 'cache') {
    event.respondWith(
      // ignoreVary: shell files are static and content-hashed; module scripts are requested
      // with CORS (an Origin header), so a `Vary: Origin` response would never match.
      caches
        .match(request, { cacheName: CACHE, ignoreVary: true })
        .then((cached) => cached ?? fetch(request)),
    );
    return;
  }
  event.respondWith(
    fetch(request).catch(async () => {
      const shell = await caches.match('/index.html', { cacheName: CACHE, ignoreVary: true });
      return shell ?? Response.error();
    }),
  );
});
