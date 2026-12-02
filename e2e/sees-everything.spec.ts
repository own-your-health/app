import { expect, test, type Page } from '@playwright/test';
import { CLIENT, FakeGoogle, FOLDER_NAME } from './fake-google';
import { viewerFiles } from '../test/helpers';

// Who is looking, as medrec 0.9.21 writes it (scripts/viewer-fixtures.mjs):
// Ash sees everything, signing in as ash@example.com, and Bea sees by the
// private rules, as bea@example.com. The household marked Ash's Nov 12 visit
// for a cough private. The folder is laid over the stand-in Drive's.

let problems: string[] = [];
let google: FakeGoogle;

test.beforeEach(async ({ page, context }) => {
  problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-29T20:00:00Z'));
  google = new FakeGoogle();
  await google.install(context);
  for (const [path, content] of Object.entries(viewerFiles())) google.writeAsMac(path, content);
});

test.afterEach(() => {
  expect(problems).toEqual([]);
  expect(google.strays).toEqual([]);
});

const main = (page: Page) => page.locator('main');
const NOV = '#/calendar?month=2026-11';
const PRIVATE_ROW = (page: Page) => main(page).locator('.row', { has: page.locator('.chip', { hasText: 'Private' }) });

async function signInAs(page: Page, email: string): Promise<void> {
  google.chooses = { displayName: 'Someone Example', emailAddress: email };
  await page.goto(`./?client=${CLIENT}`);
  await page.locator('.row', { hasText: FOLDER_NAME }).getByRole('button', { name: 'Open' }).click();
  await expect(main(page).getByRole('heading').first()).toBeVisible();
}

const go = async (page: Page, hash: string) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await expect(main(page).getByRole('heading').first()).toBeVisible();
};

test('the account of a person who sees everything has every item on everyone’s screens, each private one marked', async ({ page }) => {
  // Matched whatever the letters' case.
  await signInAs(page, 'Ash@Example.com');
  await go(page, NOV);
  await expect(PRIVATE_ROW(page)).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Show private events' })).toHaveCount(0);
  // Everyone's Costs breaks down by provider again, lists the claims, the private one marked, and has its CSV.
  await go(page, '#/costs?period=2026');
  await expect(main(page).getByRole('group', { name: 'Break down by' })).toContainText('Provider');
  await expect(PRIVATE_ROW(page)).toHaveCount(1);
  await expect(main(page).getByRole('button', { name: 'Download CSV' })).toBeVisible();
  // Everyone's Money lists the visits.
  await go(page, '#/money/events');
  await expect(PRIVATE_ROW(page)).toHaveCount(1);
  // Search finds it, marked.
  await go(page, `#/search?q=${encodeURIComponent('cough')}`);
  await expect(PRIVATE_ROW(page).first()).toBeVisible();
  // No screen says that private items are left off.
  for (const hash of ['#/', '#/calendar?view=list', '#/money', '#/money/bills', '#/papers', '#/health', '#/costs', '#/updates']) {
    await go(page, hash);
    await expect(main(page).locator('.private-line'), hash).toHaveCount(0);
    await expect(main(page), hash).not.toContainText(/only on their person’s own|never listed here|left off everyone/);
  }
  await go(page, '#/settings');
  await expect(main(page)).toContainText('Shown to you on every screen, each marked Private.');
});

for (const [whose, email] of [
  ['a person who sees by the private rules', 'bea@example.com'],
  ['nobody', 'someone.else@example.com'],
] as const) {
  test(`the account of ${whose} has today’s shared screens`, async ({ page }) => {
    await signInAs(page, email);
    for (const hash of [NOV, '#/costs?period=2026', '#/money/events', `#/search?q=${encodeURIComponent('cough')}`]) {
      await go(page, hash);
      await expect(PRIVATE_ROW(page), hash).toHaveCount(0);
    }
    await go(page, NOV);
    await expect(page.getByRole('button', { name: 'Show private events' })).toBeVisible();
    // The folder is read: Ash's October visit, not private, is listed.
    await go(page, '#/calendar?month=2026-10');
    await expect(main(page).locator('.row', { hasText: 'Ash' })).not.toHaveCount(0);
  });
}
