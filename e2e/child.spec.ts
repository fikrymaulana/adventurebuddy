import { expect, test, type Page } from '@playwright/test';

async function parentWithChild(page: Page) {
  const email = `e2e-child-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}@example.test`;
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a new account' }).tap();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).tap();
  await page.getByLabel('Nickname').fill('Sky');
  await page.getByRole('button', { name: 'Add child' }).tap();
  await expect(page.getByRole('list', { name: 'Child profiles' }).getByText('Sky')).toBeVisible();
}

test('a child plays the demo adventure to the end using touch only', async ({ page }) => {
  await parentWithChild(page);
  await page.getByRole('button', { name: 'Start child mode' }).tap();

  await expect(page.getByRole('heading', { name: 'Who is playing?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await expect(page.locator('a[href]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Sky' }).tap();
  await page.getByRole('button', { name: /Colour Hunt/ }).tap();

  const step = (name: string | RegExp) => page.getByRole('heading', { name });
  await expect(step(/Hello, explorer!/)).toBeVisible();
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(step('Which colour shall we hunt for first?')).toBeVisible();
  await page.getByRole('button', { name: 'Red' }).tap();
  await expect(step(/find something red/)).toBeVisible();
  await expect(page.getByText('Stop any time:')).toBeVisible();
  await page.getByRole('button', { name: 'I found it!' }).tap();
  await expect(step(/something soft/)).toBeVisible();
  await page.getByRole('button', { name: 'I found it!' }).tap();

  await expect(step(/mix blue and yellow/)).toBeVisible();
  await page.getByRole('button', { name: 'Purple' }).tap();
  await expect(page.getByRole('status')).toContainText('grass and leaves');
  await page.getByRole('button', { name: 'Green' }).tap();

  await expect(step(/Colour Explorer star/)).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).tap();
  await expect(step(/Colour hunt complete!/)).toBeVisible();
  await page.getByRole('button', { name: 'Back to adventures' }).tap();
  await expect(page.getByRole('heading', { name: /Pick an adventure/ })).toBeVisible();
});

test('a paused adventure resumes, and a stopped one can start again', async ({ page }) => {
  await parentWithChild(page);
  await page.getByRole('button', { name: 'Start child mode' }).tap();
  await page.getByRole('button', { name: 'Sky' }).tap();
  await page.getByRole('button', { name: /Colour Hunt/ }).tap();
  await page.getByRole('button', { name: "Let's go!" }).tap();

  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  // Reloading keeps the server's state: the session is still paused on the same step.
  await page.reload();
  await page.getByRole('button', { name: 'Start child mode' }).tap();
  await page.getByRole('button', { name: 'Sky' }).tap();
  await page.getByRole('button', { name: /Colour Hunt/ }).tap();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Carry on' }).tap();
  await expect(page.getByRole('heading', { name: /Which colour/ })).toBeVisible();

  await page.getByRole('button', { name: 'Stop' }).tap();
  await page.getByRole('button', { name: 'Yes, stop' }).tap();
  await expect(page.getByRole('heading', { name: /Adventure stopped/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back to adventures' }).tap();
  await page.getByRole('button', { name: /Colour Hunt/ }).tap();
  await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeVisible();
});

test('only a held press leaves child mode', async ({ page }) => {
  await parentWithChild(page);
  await page.getByRole('button', { name: 'Start child mode' }).tap();
  const exit = page.getByRole('button', { name: /press and hold to exit/ });
  await exit.tap();
  await expect(page.getByRole('heading', { name: 'Who is playing?' })).toBeVisible();

  await exit.focus();
  await page.keyboard.down('Space');
  await page.waitForTimeout(2300);
  await page.keyboard.up('Space');
  await expect(page.getByRole('heading', { name: 'Your children' })).toBeVisible();
});
