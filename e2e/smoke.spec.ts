import { openParent } from './helpers.ts';
import { expect, test } from '@playwright/test';

test('web app loads and reaches a ready API', async ({ page }) => {
  await openParent(page);
  await expect(page.getByRole('heading', { name: 'Adventure Buddy' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('Server ready');
});

test('API responses are not cacheable', async ({ request }) => {
  const response = await request.get('/api/v1/health/live');
  expect(response.ok()).toBe(true);
  expect(response.headers()['cache-control']).toBe('no-store');
});
