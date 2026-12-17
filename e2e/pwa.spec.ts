import { expect, test, type Page } from '@playwright/test';
import { parentWithChild, startDemo } from './helpers.ts';

/** Waits until the service worker is active and controls the page. */
async function controlled(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  if (!(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))) {
    await page.reload();
  }
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
    .toBe(true);
}

test('the cache holds exactly the app shell and nothing from the API', async ({ page }) => {
  await parentWithChild(page, 'pwa-cache');
  await controlled(page);
  await startDemo(page);

  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls: string[] = [];
    for (const name of names) {
      for (const request of await (await caches.open(name)).keys()) {
        urls.push(new URL(request.url).pathname);
      }
    }
    return { names, urls: urls.sort() };
  });
  expect(cached.names).toHaveLength(1);
  expect(cached.names[0]).toMatch(/^adventure-buddy-shell-[0-9a-f]{16}$/);
  expect(cached.urls.some((url) => url.startsWith('/api'))).toBe(false);
  expect(cached.urls).toContain('/index.html');
  expect(cached.urls).toContain('/manifest.webmanifest');
  for (const url of cached.urls) {
    expect(url).toMatch(
      /^\/(index\.html|manifest\.webmanifest|favicon\.svg|icons\/[\w-]+\.png|assets\/[\w-]+\.(js|css))$/,
    );
  }
});

test('the manifest makes the app installable', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBe('/manifest.webmanifest');
  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    display: string;
    start_url: string;
    icons: { sizes: string; purpose: string }[];
  };
  expect(manifest).toMatchObject({ display: 'standalone', start_url: '/' });
  expect(manifest.icons.map((icon) => `${icon.sizes} ${icon.purpose}`)).toEqual([
    '192x192 any',
    '512x512 any',
    '512x512 maskable',
  ]);
});

test('the parent area says when it is offline', async ({ page, context }) => {
  await parentWithChild(page, 'pwa-parent');
  await context.setOffline(true);
  await expect(page.getByText('You’re offline. Changes can’t be saved')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText('You’re offline.')).toHaveCount(0);
});

test('the player cannot move on while offline and carries on afterwards', async ({
  page,
  context,
}) => {
  await parentWithChild(page, 'pwa-player');
  await startDemo(page);

  await context.setOffline(true);
  await expect(page.getByText('Waiting for the internet… Your place is saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: "Let's go!" })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText('Waiting for the internet')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeVisible();
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(
    page.getByRole('heading', { name: 'Which colour shall we hunt for first?' }),
  ).toBeVisible();
});

test('a command lost with the connection is applied exactly once after reconnecting', async ({
  page,
  context,
}) => {
  await parentWithChild(page, 'pwa-lost');
  await startDemo(page);

  // The server applies the command, but the answer never reaches the browser.
  const keys: string[] = [];
  let dropNext = true;
  await page.route('**/api/v1/adventure-sessions/*/commands', async (route) => {
    keys.push((route.request().postDataJSON() as { idempotencyKey: string }).idempotencyKey);
    const response = await route.fetch();
    if (dropNext) {
      dropNext = false;
      await context.setOffline(true);
      await route.abort('internetdisconnected');
      return;
    }
    await route.fulfill({ response });
  });
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(page.getByText('Waiting for the internet… Your place is saved.')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeVisible();

  await context.setOffline(false);
  // One step forward, not two: the resend used the same key, which the server replays.
  await expect(
    page.getByRole('heading', { name: 'Which colour shall we hunt for first?' }),
  ).toBeVisible();
  await expect.poll(() => keys.length).toBeGreaterThanOrEqual(1);
  expect(new Set(keys).size).toBe(1);
});

test('starting without a connection shows an offline screen, then recovers', async ({
  page,
  context,
}) => {
  await parentWithChild(page, 'pwa-start');
  await controlled(page);

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'No internet connection' })).toBeVisible();
  await expect(page.getByText('Adventure Buddy needs the internet to start.')).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByRole('button', { name: 'Start child mode' })).toBeVisible();
});
