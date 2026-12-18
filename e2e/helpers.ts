import { expect, type Page } from '@playwright/test';

/** Registers a new parent with one child, Sky, and waits for the dashboard. */
export async function parentWithChild(page: Page, prefix = 'e2e') {
  const email = `${prefix}-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}@example.test`;
  // Every test signs up, and the API limits sign-ups per client address.
  const part = () => String(1 + Math.floor(Math.random() * 250));
  await page
    .context()
    .setExtraHTTPHeaders({ 'x-forwarded-for': `10.${part()}.${part()}.${part()}` });
  await page.goto('/');
  await page.getByRole('button', { name: 'Create a new account' }).tap();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill('correct horse battery');
  await page.getByRole('button', { name: 'Create account' }).tap();
  await page.getByLabel('Nickname').fill('Sky');
  await page.getByRole('button', { name: 'Add child' }).tap();
  await expect(page.getByRole('list', { name: 'Child profiles' }).getByText('Sky')).toBeVisible();
}

/** From the dashboard into the demo adventure's first step. */
export async function startDemo(page: Page) {
  await page.getByRole('button', { name: 'Start child mode' }).tap();
  await page.getByRole('button', { name: "I'm Bored!" }).tap();
  await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeVisible();
}
