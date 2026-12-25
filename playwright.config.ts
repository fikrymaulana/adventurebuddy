import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const isCI = Boolean(process.env.CI);
// Set API_PORT (and API_PROXY_TARGET to match) when port 3000 is taken on this machine.
const apiPort = process.env.API_PORT ?? '3000';

/**
 * End-to-end tests run the real API and web dev servers against the local (or CI) database.
 * The `pwa` project runs against the production build (`vite preview`), so the real service
 * worker is installed (ADR 0008). Locally: `pnpm db:up` first. Running servers are reused.
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'mobile-chromium', use: { ...devices['Pixel 7'] }, testIgnore: /pwa\.spec\.ts/ },
    {
      name: 'tablet-chromium',
      use: { ...devices['Galaxy Tab S9'] },
      testIgnore: /pwa\.spec\.ts/,
    },
    {
      name: 'pwa',
      use: { ...devices['Pixel 7'], baseURL: 'http://127.0.0.1:4173' },
      testMatch: /pwa\.spec\.ts/,
    },
  ],
  webServer: [
    {
      command: 'pnpm --filter @adventure-buddy/api dev',
      url: `http://127.0.0.1:${apiPort}/api/v1/health/live`,
      // Lets each test be its own client for the sign-up limit (see parentWithChild).
      env: {
        TRUST_PROXY: 'true',
        CONTENT_SOURCE: 'directory',
        CONTENT_ROOT: resolve('examples/demo-content'),
        GUEST_PACK_CHECKSUMS: createHash('sha256')
          .update(readFileSync('examples/demo-content/colour-hunt/pack.json'))
          .digest('hex'),
      },
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
    {
      command: 'pnpm --filter @adventure-buddy/web dev',
      url: 'http://127.0.0.1:5173',
      reuseExistingServer: !isCI,
      timeout: 30_000,
    },
    {
      command:
        'pnpm --filter @adventure-buddy/web build && pnpm --filter @adventure-buddy/web preview',
      url: 'http://127.0.0.1:4173',
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
  ],
});
