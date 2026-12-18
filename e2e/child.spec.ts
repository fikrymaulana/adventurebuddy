import { expect, test } from '@playwright/test';
import { parentWithChild, startDemo } from './helpers.ts';

test('a child plays the demo adventure to the end using touch only', async ({ page }) => {
  await parentWithChild(page);
  await page.getByRole('button', { name: 'Start child mode' }).tap();

  // Straight to the companion: nobody is asked who is playing or which adventure.
  const bored = page.getByRole('button', { name: "I'm Bored!" });
  await expect(bored).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign out' })).toHaveCount(0);
  await expect(page.locator('a[href]')).toHaveCount(0);
  await bored.tap();

  const step = (name: string | RegExp) => page.getByRole('heading', { name });
  await expect(step(/Hello, explorer!/)).toBeVisible();
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await expect(step('Which colour shall we hunt for first?')).toBeVisible();
  await page.getByRole('button', { name: 'Red' }).tap();
  await expect(step(/find something red/)).toBeVisible();
  await expect(page.getByText('Stop any time:')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Mission 1' })).toBeVisible();
  await page.getByRole('button', { name: 'I found it!' }).tap();
  await expect(step(/something soft/)).toBeVisible();
  await expect(page.getByRole('img', { name: 'Mission 2' })).toBeVisible();
  await page.getByRole('button', { name: 'I found it!' }).tap();

  await expect(step(/mix blue and yellow/)).toBeVisible();
  await page.getByRole('button', { name: 'Purple' }).tap();
  await expect(page.getByRole('status')).toContainText('grass and leaves');
  await page.getByRole('button', { name: 'Green' }).tap();

  await expect(step(/Colour Explorer star/)).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).tap();
  await expect(step(/Colour hunt complete!/)).toBeVisible();
  await expect(page.getByTestId('companion')).toHaveAttribute('data-mood', 'celebrating');
  await page.getByRole('button', { name: 'Another Adventure!' }).tap();
  await expect(bored).toBeVisible();
});

test('a paused adventure resumes, and a stopped one can start again', async ({ page }) => {
  await parentWithChild(page);
  await startDemo(page);
  await page.getByRole('button', { name: "Let's go!" }).tap();

  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  await page.getByRole('button', { name: 'Carry on' }).tap();
  await expect(page.getByRole('heading', { name: /Which colour/ })).toBeVisible();
  await page.getByRole('button', { name: 'Pause' }).tap();
  await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible();
  // Reloading stays in child mode and keeps the server's place in the adventure.
  await page.reload();
  await page.getByRole('button', { name: 'Keep going!' }).tap();
  await expect(page.getByRole('heading', { name: /Which colour/ })).toBeVisible();

  await page.getByRole('button', { name: 'Stop' }).tap();
  await page.getByRole('button', { name: 'Yes, stop' }).tap();
  await expect(page.getByRole('heading', { name: /Adventure stopped/ })).toBeVisible();
  await page.getByRole('button', { name: 'Back to the start' }).tap();
  await page.getByRole('button', { name: "I'm Bored!" }).tap();
  await expect(page.getByRole('heading', { name: /Hello, explorer!/ })).toBeVisible();
});

test('only a held press leaves child mode', async ({ page }) => {
  await parentWithChild(page);
  await page.getByRole('button', { name: 'Start child mode' }).tap();
  const exit = page.getByRole('button', { name: /press and hold to exit/ });
  await exit.tap();
  await expect(page.getByRole('button', { name: "I'm Bored!" })).toBeVisible();

  await exit.focus();
  await page.keyboard.down('Space');
  await page.waitForTimeout(2300);
  await page.keyboard.up('Space');
  await expect(page.getByRole('heading', { name: 'Your children' })).toBeVisible();
});

test('a reload mid-mission keeps the mission and its progress', async ({ page }) => {
  await parentWithChild(page);
  await startDemo(page);
  await page.getByRole('button', { name: "Let's go!" }).tap();
  await page.getByRole('button', { name: 'Blue' }).tap();
  await page.getByRole('button', { name: 'Skip this one' }).tap();
  await expect(page.getByRole('img', { name: 'Mission 2' })).toBeVisible();

  await page.reload();
  await page.getByRole('button', { name: 'Keep going!' }).tap();
  await expect(page.getByRole('heading', { name: /something soft/ })).toBeVisible();
  await expect(page.getByRole('img', { name: 'Mission 2' })).toBeVisible();
});

test('reduced motion stops every animation', async ({ page }) => {
  const running = () =>
    page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running').length);
  await parentWithChild(page);
  await startDemo(page);
  expect(await running()).toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await running()).toBe(0);
  await expect(page.getByTestId('companion')).toBeVisible();
});

test('the main button is in view on a small phone and in landscape', async ({ page }) => {
  for (const viewport of [
    { width: 320, height: 568 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(viewport);
    await parentWithChild(page);
    const inView = async (name: string) => {
      const button = page.getByRole('button', { name });
      await expect(button).toBeInViewport({ ratio: 1 });
      // Nothing may push the page sideways.
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      await button.tap();
    };
    await page.getByRole('button', { name: 'Start child mode' }).tap();
    await inView("I'm Bored!");
    await inView("Let's go!");
    await page.getByRole('button', { name: 'Red' }).tap();
    // The pinned button must not hide what to do.
    const edges = async (role: 'heading' | 'button', name: string | RegExp) => {
      const box = await page.getByRole(role, { name }).boundingBox();
      return { top: box?.y ?? 0, bottom: (box?.y ?? 0) + (box?.height ?? 0) };
    };
    const instruction = await edges('heading', /find something red/);
    expect(instruction.bottom).toBeLessThanOrEqual((await edges('button', 'I found it!')).top);
    await inView('I found it!');
    await expect(page.getByRole('img', { name: 'Mission 2' })).toBeInViewport();
    await inView('I found it!');
    await page.getByRole('button', { name: 'Green' }).tap();
    await inView('Next');
    await expect(page.getByRole('button', { name: 'Another Adventure!' })).toBeInViewport();
    if (viewport.height > viewport.width) {
      // Upright, the companion is in the middle; on its side it stands next to the step.
      const box = await page.getByTestId('companion').boundingBox();
      const centre = (box?.x ?? 0) + (box?.width ?? 0) / 2;
      expect(Math.abs(centre - viewport.width / 2)).toBeLessThan(2);
    }
    await page.context().clearCookies();
  }
});
