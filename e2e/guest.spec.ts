import { expect, test } from '@playwright/test';

test('guests play immediately, resume, see one parent reminder and keep playing', async ({
  page,
}) => {
  await page.goto('/');
  const tap = (name: string) => page.getByRole('button', { name, exact: true }).tap();
  await expect(page.getByLabel('Email')).toHaveCount(0);
  for (let round = 1; round <= 3; round++) {
    await tap("I'm Bored!");
    if (round === 1) {
      await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeVisible();
      await page.reload();
      await tap('Keep going!');
    }
    await tap("Let's go!");
    await tap('Red');
    await tap('I found it!');
    await expect(page.getByRole('heading', { name: /something soft/ })).toBeVisible();
    await tap('I found it!');
    await tap('Green');
    await tap('Next');
    await expect(page.getByRole('heading', { name: /Colour hunt complete!/ })).toBeVisible();
    await expect(page.getByText(/Two adventures complete!/)).toHaveCount(round === 2 ? 1 : 0);
    if (round === 2) await expect(page.getByText(/Two adventures complete!/)).toBeInViewport();
    await tap('Another Adventure!');
  }
});

test('a grown-up can select the older guest band without signing in', async ({ page }) => {
  await page.goto('/');
  await page
    .getByRole('button', { name: 'Grown-ups: hold for age & sign in' })
    .press('Space', { delay: 2100 });
  await page.getByRole('button', { name: 'Ages 6–8' }).tap();
  const start = page.waitForRequest(
    (r) => r.url().endsWith('/api/v1/guest') && r.method() === 'POST',
  );
  await page.getByRole('button', { name: "I'm Bored!" }).tap();
  expect((await start).postDataJSON()).toEqual({ ageBand: '6-8' });
  await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeVisible();
});
