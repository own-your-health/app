import { expect, test, type Page, type Route } from '@playwright/test';
import { demoJson, vaccineCase } from '../test/helpers';
import { lay } from './lay';

// The vaccines a payer's claim tells of (medrec 0.9.11 and later): Robin's
// records are medrec's own fixture of them, whose views medrec 0.9.11 writes
// (scripts/vaccine-fixtures.mjs).

const ROBIN = demoJson<{ people: { id: string; name: string }[] }>('household.json').people.find((p) => p.name === 'Robin Example')!.id;
const VIEW = Object.keys(vaccineCase()).find((f) => f.startsWith(`views/${ROBIN}/records-immunization-`))!;

const go = (page: Page, path: string) => page.goto(`./?demo${path}`);
const main = (page: Page) => page.locator('main');
const doses = (page: Page) => main(page).locator('.card', { has: page.locator('.card-head h2', { hasText: /^Doses given$/ }) });

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(m.text());
  });
  await page.clock.setFixedTime(new Date('2026-11-22T20:00:00Z'));
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

test('each vaccine a claim tells of is listed by itself with the person’s vaccines, from a claim, and opens its claim', async ({ page }) => {
  await lay(page, vaccineCase());
  await go(page, `#/p/${ROBIN}/immunizations`);
  const rows = doses(page).locator('.row');
  await expect(rows.locator('.row-title')).toHaveText(['SAMPLE VACCINE A', 'Example Clinic', 'Sample vaccines A and B', 'Sample vaccine B', 'Sample flu vaccine']);
  // Its claim's page names where it came from.
  await expect(rows.nth(0).locator('.row-meta')).toHaveText('Oct 2, 2025 · from a claim');
  // The filed record keeps its own dose and date, and is no claim's.
  await expect(rows.nth(4).locator('.row-meta')).toHaveText(/^Oct 1, 2024 · (?!.*from a claim)/);
  await expect(doses(page).getByText('Technical details')).toHaveCount(0);
  // Its page is its claim's.
  await rows.nth(2).click();
  await expect(page).toHaveURL(new RegExp(`#/p/${ROBIN}/r/r_twovaccinesa+$`));
  await expect(main(page).locator('h1')).toHaveText('Sample vaccines A and B');
});

test('a view still arriving is read again, and its vaccines are drawn on the open page once it is there', async ({ page }) => {
  // Listed in the folder, as Drive lists a file still being written, but not yet there to read.
  await lay(page, vaccineCase());
  const unwritten = (route: Route) => route.fulfill({ status: 404, body: 'not found' });
  await page.route(`**/demo/${VIEW}`, unwritten);
  await go(page, `#/p/${ROBIN}/immunizations`);
  await expect(doses(page).locator('.row-title')).toHaveText(['Sample flu vaccine']);
  await expect(doses(page).locator('details', { hasText: 'Technical details' })).toHaveCount(1);
  // medrec finishes writing it, and the app comes to the front.
  await page.unroute(`**/demo/${VIEW}`, unwritten);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(doses(page).locator('.row-title')).toHaveText(['SAMPLE VACCINE A', 'Example Clinic', 'Sample vaccines A and B', 'Sample vaccine B', 'Sample flu vaccine']);
  await expect(doses(page).locator('details', { hasText: 'Technical details' })).toHaveCount(0);
  // The browser's word on the 404 the test served, and nothing else.
  expect(problems.filter((m) => m.includes('404'))).toEqual(['Failed to load resource: the server responded with a status of 404 (Not Found)']);
  problems = problems.filter((m) => !m.includes('404'));
});

test('the doctor’s sheet lists them from a claim, and leaves one off with its claim marked private until it is included', async ({ page }) => {
  const sheet = (page: Page) => main(page).locator('.sheet-section', { has: page.locator('h2', { hasText: /^Vaccines$/ }) }).locator('li');
  await lay(page, vaccineCase());
  await go(page, `#/health/doctor?who=${ROBIN}`);
  await expect(sheet(page)).toHaveText(['SAMPLE VACCINE A · Oct 2, 2025 · from a claim', 'Example Clinic · Sep 9, 2025 · from a claim', 'Sample vaccines A and B · Jun 6, 2025 · from a claim', 'Sample vaccine B · Apr 4, 2025 · from a claim', 'Sample flu vaccine · Oct 1, 2024']);
  await lay(page, vaccineCase('marked'));
  await page.reload();
  await expect(sheet(page)).toHaveText(['SAMPLE VACCINE A · Oct 2, 2025 · from a claim', 'Example Clinic · Sep 9, 2025 · from a claim', 'Sample vaccine B · Apr 4, 2025 · from a claim', 'Sample flu vaccine · Oct 1, 2024']);
  await main(page).getByRole('button', { name: /^Include \d+ private items?$/ }).click();
  await expect(sheet(page)).toContainText(['Sample vaccines A and B · Jun 6, 2025 · from a claim']);
});

test('a person’s immunization view that is missing or does not read opens the folder with the filed vaccines alone, and says why under Technical details', async ({ page }) => {
  for (const overlay of [{ ...vaccineCase(), [VIEW]: null }, { ...vaccineCase(), [VIEW]: '{' }]) {
    await lay(page, overlay);
    await go(page, '');
    await expect(main(page)).toContainText('Where everyone stands');
    await go(page, `#/p/${ROBIN}/immunizations`);
    await expect(doses(page).locator('.row-title')).toHaveText(['Sample flu vaccine']);
    const tech = doses(page).locator('details', { hasText: 'Technical details' });
    await expect(tech).toHaveCount(1);
    await expect(tech.locator('p')).toBeHidden();
    await tech.getByText('Technical details').click();
    await expect(tech.locator('p')).toHaveText(/^medrec’s immunizations, views\/\S+\/records-immunization-0\.json, .+, so no vaccine a claim tells of is listed/);
    // Nowhere else is it said.
    await go(page, `#/health/doctor?who=${ROBIN}`);
    await expect(main(page)).not.toContainText('records-immunization');
    await expect(main(page)).not.toContainText('from a claim');
  }
});
