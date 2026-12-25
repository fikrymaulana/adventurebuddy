import { openParent } from './helpers.ts';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { parentWithChild, startDemo } from './helpers.ts';

/** WCAG 2.1 A and AA rules, contrast included (ADR 0008 §5). */
async function expectAccessible(page: Page, label: string) {
  // Let entrance animations finish: mid-fade text would be measured at partial opacity. The
  // companion's own movement never ends, so it is not waited for.
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getComputedTiming().endTime !== Infinity)
        .map((animation) => animation.finished),
    ),
  );
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const problems = results.violations.map(
    (violation) =>
      `${violation.id}: ${violation.nodes.map((node) => node.target.join(' ')).join(', ')}`,
  );
  expect(problems, label).toEqual([]);
}

test('the parent area, child home and first steps meet WCAG AA', async ({ page }) => {
  await openParent(page);
  await expect(page.getByRole('button', { name: 'Create a new account' })).toBeVisible();
  await expectAccessible(page, 'sign in');

  await parentWithChild(page, 'a11y');
  await expectAccessible(page, 'dashboard');

  await page.getByRole('button', { name: 'Start child mode' }).tap();
  const bored = page.getByRole('button', { name: "I'm Bored!" });
  await expect(bored).toBeVisible();
  await expectAccessible(page, 'child home');
  await bored.tap();

  const step = (name: string | RegExp) => page.getByRole('heading', { name });
  await expect(step(/Hello, explorer!/)).toBeVisible();
  await expectAccessible(page, 'dialogue');
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(step('Which colour shall we hunt for first?')).toBeVisible();
  await expectAccessible(page, 'choice');
  await page.getByRole('button', { name: 'Red' }).tap();
  await expect(step(/find something red/)).toBeVisible();
  await expectAccessible(page, 'physical activity');
});

test('later steps, pausing, stopping and finishing meet WCAG AA', async ({ page }) => {
  const step = (name: string | RegExp) => page.getByRole('heading', { name });
  await parentWithChild(page, 'a11y-later');
  await startDemo(page);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await page.getByRole('button', { name: 'Red' }).tap();
  await page.getByRole('button', { name: 'I found it!' }).tap();
  await page.getByRole('button', { name: 'I found it!' }).tap();
  await expect(step(/mix blue and yellow/)).toBeVisible();
  await expectAccessible(page, 'question');
  await page.getByRole('button', { name: 'Purple' }).tap();
  await expect(page.getByRole('status')).toContainText('grass and leaves');
  await expectAccessible(page, 'question hint');
  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(step('Paused')).toBeVisible();
  await expectAccessible(page, 'paused');
  await page.getByRole('button', { name: 'Carry on' }).tap();
  await page.getByRole('button', { name: 'Stop' }).tap();
  await expect(step('Stop this adventure?')).toBeVisible();
  await expectAccessible(page, 'stop question');
  await page.getByRole('button', { name: 'Keep playing' }).tap();
  await page.getByRole('button', { name: 'Green' }).tap();
  await expect(step(/Colour Explorer star/)).toBeVisible();
  await expectAccessible(page, 'reward');
  await page.getByRole('button', { name: 'Next' }).tap();
  await expect(step(/Colour hunt complete!/)).toBeVisible();
  await expectAccessible(page, 'completed');
});

test('child mode can be played with a keyboard alone', async ({ page }) => {
  await parentWithChild(page, 'a11y-keys');
  await startDemo(page);
  // Focus moves to each new step's heading; Tab reaches its action, Enter activates it.
  await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeFocused();
  const go = page.getByRole('button', { name: "Let's go!" });
  const shadow = () => go.evaluate((el) => getComputedStyle(el).boxShadow);
  const unfocused = await shadow();
  for (let i = 0; i < 10 && !(await go.evaluate((el) => el === document.activeElement)); i++) {
    await page.keyboard.press('Tab');
  }
  await expect(go).toBeFocused();
  // The focus ring is a box-shadow ring (Tailwind `ring`), not an outline.
  expect(await shadow()).not.toBe('none');
  expect(await shadow()).not.toBe(unfocused);
  await page.keyboard.press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Which colour shall we hunt for first?' }),
  ).toBeFocused();
});
