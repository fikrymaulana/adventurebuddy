import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { defaultClientConditions } from 'vite';
import { defineConfig } from 'vitest/config';
import { serviceWorker } from './build/service-worker-plugin.ts';

/**
 * Reads API_PROXY_TARGET from the environment or the repository .env. Uses parseEnv rather than
 * Vite's loadEnv, which would also apply NODE_ENV from .env and ship React's development build.
 * Nothing read here reaches the browser bundle.
 */
function apiProxyTarget(): string {
  const fromProcess = process.env.API_PROXY_TARGET;
  if (fromProcess) return fromProcess;
  const envFile = new URL('../../.env', import.meta.url);
  const fromFile = existsSync(envFile)
    ? parseEnv(readFileSync(envFile, 'utf8')).API_PROXY_TARGET
    : undefined;
  return fromFile ?? 'http://127.0.0.1:3000';
}

export default defineConfig(() => {
  const apiProxy = { '/api': { target: apiProxyTarget() } };

  return {
    plugins: [
      react(),
      tailwindcss(),
      serviceWorker({
        root: import.meta.dirname,
        publicDir: new URL('./public', import.meta.url).pathname,
      }),
    ],
    resolve: {
      // Use workspace packages' TypeScript source directly.
      conditions: ['@adventure-buddy/source', ...defaultClientConditions],
    },
    // The browser talks to a single origin; /api is proxied, so no CORS is needed.
    server: { host: '127.0.0.1', port: 5173, strictPort: true, proxy: apiProxy },
    preview: { host: '127.0.0.1', port: 4173, strictPort: true, proxy: apiProxy },
    // No public source maps: they could expose code paths and embedded strings.
    build: { sourcemap: false },
    test: { environment: 'jsdom' },
  };
});
