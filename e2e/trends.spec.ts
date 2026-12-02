import { expect, test, type Page } from '@playwright/test';
import { CLIENT, FakeGoogle, FOLDER_NAME } from './fake-google';
import { wearableFiles } from '../test/helpers';

// What medrec 0.9.23 writes of a watch (scripts/wearable-fixtures.mjs): Ash's
// watch gives 37 days, Oct 13 to Nov 18, 2026, and a cholesterol result from
// Ash's chart; Bea has a result and no watch. The folder is laid over the
// stand-in Drive's.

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
  for (const [path, content] of Object.entries(wearableFiles())) google.writeAsMac(path, content);
});

test.afterEach(() => {
  expect(problems).toEqual([]);
  expect(google.strays).toEqual([]);
});

const main = (page: Page) => page.locator('main');
const ASH = JSON.parse(wearableFiles()['household.json']!).people.find((p: { name: string }) => p.name === 'Ash Example').id as string;
const BEA = JSON.parse(wearableFiles()['household.json']!).people.find((p: { name: string }) => p.name === 'Bea Example').id as string;

async function open(page: Page): Promise<void> {
  await page.goto(`./?client=${CLIENT}`);
  await page.locator('.row', { hasText: FOLDER_NAME }).getByRole('button', { name: 'Open' }).click();
  await expect(main(page).getByRole('heading').first()).toBeVisible();
}

const go = async (page: Page, hash: string) => {
  await page.evaluate((x) => (location.hash = x), hash);
  await expect(main(page).getByRole('heading').first()).toBeVisible();
};

test('a person’s Health links their trends, which lead with sleep, heart, oxygen, weight and steps over the last 30 days', async ({ page }, info) => {
  await open(page);
  await go(page, `#/health?who=${ASH}`);
  await main(page).getByRole('link', { name: 'Trends' }).click();
  await expect(main(page).getByRole('heading', { level: 1 })).toHaveText('Ash’s trends');
  await expect(main(page).locator('.lead')).toContainText('Oct 20, 2026 to Nov 18, 2026');
  await expect(main(page).locator('.card.trend h2')).toHaveText(['Sleep', 'Resting heart rate', 'Heart rate variability', 'Blood oxygen', 'Weight', 'Steps']);
  await expect(main(page).locator('.card.trend').first().getByRole('img')).toBeVisible();
  // Two weighings on Nov 14 are two readings.
  const weight = main(page).locator('.card.trend', { hasText: 'Weight' });
  await weight.locator('summary').click();
  await expect(weight.locator('tbody tr', { hasText: 'Nov 14, 2026' })).toHaveCount(2);
  // The nap counts on its day beside the night's sleep.
  const sleep = main(page).locator('.card.trend', { hasText: 'Sleep' });
  await sleep.locator('summary').click();
  await expect(sleep.locator('tbody tr', { hasText: 'Nov 8, 2026' })).toHaveCount(2);
  await expect(sleep).toContainText('A day counts every sleep on it, a nap too.');
  // Anything else the watch gives, by medrec's name.
  await expect(main(page).locator('.card', { hasText: 'More from the watch' })).toContainText('Active zone minutes, daily total');
  await page.screenshot({ path: `${process.env.HOME}/.cache/oyh-shots/trends/trends-${info.project.name}.png`, fullPage: true });
  await main(page).getByRole('link', { name: '7 days' }).click();
  await expect(main(page).locator('.lead')).toContainText('Nov 12, 2026 to Nov 18, 2026');
  await expect(page).toHaveURL(/days=7/);
});

test('the watch’s data stays off everything but Trends', async ({ page }) => {
  await open(page);
  await go(page, `#/calendar?view=list&who=${ASH}`);
  await expect(main(page)).not.toContainText(/Resting heart rate|Heart rate --resting|Sleep duration|Body weight/);
  await go(page, `#/search?q=${encodeURIComponent('heart rate')}`);
  await expect(main(page)).not.toContainText('Heart rate --resting');
  await go(page, `#/health?who=${ASH}`);
  // The chart's one result, and none of the watch's 212 records.
  await expect(main(page)).toContainText('Quiet: 1 item that are not news');
  await expect(main(page)).not.toContainText(/Heart rate --resting|Sleep duration|Body weight/);
});

test('when a person’s watch data is behind their records, Trends is still linked and says why', async ({ page }) => {
  const index = `Ash Example/index.json`;
  google.writeAsMac(index, wearableFiles()[index]!.replace('"rev":', '"rev": 0, "was":'));
  await open(page);
  await go(page, `#/health?who=${ASH}`);
  await main(page).getByRole('link', { name: 'Trends' }).click();
  await expect(main(page)).toContainText('medrec’s file of watch data is behind their records, so it is not shown.');
});

test('someone without a watch has no Trends link, and their trends say so', async ({ page }) => {
  await open(page);
  await go(page, `#/health?who=${BEA}`);
  await expect(main(page).getByRole('link', { name: 'Trends' })).toHaveCount(0);
  await go(page, `#/health/trends?who=${BEA}`);
  await expect(main(page)).toContainText('No watch or band data for Bea yet.');
});
