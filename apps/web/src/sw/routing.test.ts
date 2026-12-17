import { describe, expect, it } from 'vitest';
import { routeRequest } from './routing.ts';

const origin = 'https://app.example.test';
const shell = new Set(['/index.html', '/assets/index-abc123.js', '/icons/icon-192.png']);
const route = (path: string, overrides: { method?: string; mode?: string; host?: string } = {}) =>
  routeRequest(
    {
      url: `${overrides.host ?? origin}${path}`,
      method: overrides.method ?? 'GET',
      mode: overrides.mode ?? 'no-cors',
      origin,
    },
    shell,
  );

describe('service worker routing', () => {
  it('serves this build’s shell files from the cache', () => {
    expect(route('/assets/index-abc123.js')).toBe('cache');
    expect(route('/icons/icon-192.png')).toBe('cache');
  });

  it.each([
    '/api/v1/auth/me',
    '/api/v1/adventure-sessions/01930000-0000-7000-8000-000000000001',
    '/api/v1/adventure-sessions/01930000-0000-7000-8000-000000000001/media/abc.mp3',
    '/api',
  ])('never handles the API: %s', (path) => {
    expect(route(path)).toBe('network');
    expect(route(path, { mode: 'navigate' })).toBe('network');
  });

  it('loads pages network first', () => {
    expect(route('/', { mode: 'navigate' })).toBe('navigate');
    expect(route('/anything', { mode: 'navigate' })).toBe('navigate');
  });

  it('leaves everything else to the network', () => {
    expect(route('/assets/index-abc123.js', { method: 'POST' })).toBe('network');
    expect(route('/assets/index-abc123.js', { host: 'https://cdn.example.test' })).toBe('network');
    expect(route('/assets/index-abc123.js?v=2')).toBe('network');
    expect(route('/assets/unknown.js')).toBe('network');
  });
});
