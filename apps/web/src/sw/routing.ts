/**
 * What the service worker does with a request (ADR 0008 §1). Pure, so the rules are unit tested.
 *
 * - `network`: not handled at all; the browser fetches as if there were no service worker.
 * - `cache`: one of this build's shell files, served from the cache.
 * - `navigate`: a page load; network first, the cached shell when offline.
 */
export type Route = 'network' | 'cache' | 'navigate';

export interface RouteInput {
  url: string;
  method: string;
  mode: string;
  /** The service worker's own origin. */
  origin: string;
}

export function routeRequest(request: RouteInput, shellFiles: ReadonlySet<string>): Route {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== request.origin) return 'network';
  // Never touch the API: sessions, steps, media and auth always go to the network uncached.
  if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return 'network';
  if (request.mode === 'navigate') return 'navigate';
  if (url.search === '' && shellFiles.has(url.pathname)) return 'cache';
  return 'network';
}
