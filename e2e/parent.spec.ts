import { expect, test } from '@playwright/test';

test('a parent creates an account, adds a child, signs out and back in', async ({ page }) => {
  const email = `e2e-${String(Date.now())}-${String(Math.floor(Math.random() * 1e6))}@example.test`;
  const password = 'correct horse battery';

  await page.goto('/');
  await page.getByRole('button', { name: 'Create a new account' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create account' }).click();

  await expect(page.getByRole('heading', { name: 'Your children' })).toBeVisible();
  await page.getByLabel('Nickname').fill('Sky');
  await page.getByLabel('Age').selectOption('6-8');
  await page.getByRole('button', { name: 'Add child' }).click();
  const profiles = page.getByRole('list', { name: 'Child profiles' });
  await expect(profiles.getByText('Sky')).toBeVisible();

  // The session survives a reload: it lives in an HttpOnly cookie, not in page state.
  await page.reload();
  await expect(profiles.getByText('Sky')).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.find((cookie) => /^(__Host-)?ab_session$/.test(cookie.name))).toMatchObject({
    httpOnly: true,
    sameSite: 'Lax',
  });

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Parent sign in' })).toBeVisible();

  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(profiles.getByText('Sky')).toBeVisible();
});
