import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page, type Route } from '@playwright/test';
import { demoJson, FIXTURES, vaccineCase } from '../test/helpers';
import { lay } from './lay';

// The vaccines a payer's claim tells of (medrec 0.9.11 and later): Robin's
// records are medrec's own fixture of them, whose views medrec 0.9.11 writes
// (scripts/vaccine-fixtures.mjs). Their invented CVX codes are named by
// medrec's invented table, served in place of the app's copy of CDC's, but
// where a test says otherwise.

const ROBIN = demoJson<{ people: { id: string; name: string }[] }>('household.json').people.find((p) => p.name === 'Robin Example')!.id;
const VIEW = Object.keys(vaccineCase()).find((f) => f.startsWith(`views/${ROBIN}/records-immunization-`))!;

const TABLE = '**/app/tables/cvx.txt';
const INVENTED = readFileSync(join(FIXTURES, 'vaccines', 'medrec', 'cvx.txt'), 'utf8');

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
  await page.route(TABLE, (route) => route.fulfill({ contentType: 'text/plain', body: INVENTED }));
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

test('each vaccine a claim tells of is listed by itself with the person’s vaccines, from a claim, and opens its claim', async ({ page }) => {
  await lay(page, vaccineCase());
  await go(page, `#/p/${ROBIN}/immunizations`);
  const rows = doses(page).locator('.row');
  // Each by CDC's name of its CVX code, the claim's words as printed beside.
  await expect(rows.locator('.row-title')).toHaveText(['Sample A', 'Sample A', 'Sample A and Sample B', 'Sample B', 'Sample flu vaccine']);
  // Its claim's page names where it came from.
  await expect(rows.locator('.row-meta')).toHaveText([
    'Oct 2, 2025 · from a claim · SAMPLE VACCINE A',
    'Sep 9, 2025 · from a claim · Example Clinic',
    'Jun 6, 2025 · from a claim · Sample vaccines A and B',
    'Apr 4, 2025 · from a claim · Sample vaccine B',
    /^Oct 1, 2024 · /,
  ]);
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
  await expect(doses(page).locator('.row-title')).toHaveText(['Sample A', 'Sample A', 'Sample A and Sample B', 'Sample B', 'Sample flu vaccine']);
  await expect(doses(page).locator('details', { hasText: 'Technical details' })).toHaveCount(0);
  // The browser's word on the 404 the test served, and nothing else.
  expect(problems.filter((m) => m.includes('404'))).toEqual(['Failed to load resource: the server responded with a status of 404 (Not Found)']);
  problems = problems.filter((m) => !m.includes('404'));
});

test('the doctor’s sheet lists them from a claim, and leaves one off with its claim marked private until it is included', async ({ page }) => {
  const sheet = (page: Page) => main(page).locator('.sheet-section', { has: page.locator('h2', { hasText: /^Vaccines$/ }) }).locator('li');
  await lay(page, vaccineCase());
  await go(page, `#/health/doctor?who=${ROBIN}`);
  await expect(sheet(page)).toHaveText([
    'Sample A · Oct 2, 2025 · from a claim · SAMPLE VACCINE A',
    'Sample A · Sep 9, 2025 · from a claim · Example Clinic',
    'Sample A and Sample B · Jun 6, 2025 · from a claim · Sample vaccines A and B',
    'Sample B · Apr 4, 2025 · from a claim · Sample vaccine B',
    'Sample flu vaccine · Oct 1, 2024',
  ]);
  await lay(page, vaccineCase('marked'));
  await page.reload();
  await expect(sheet(page)).toHaveText(['Sample A · Oct 2, 2025 · from a claim · SAMPLE VACCINE A', 'Sample A · Sep 9, 2025 · from a claim · Example Clinic', 'Sample B · Apr 4, 2025 · from a claim · Sample vaccine B', 'Sample flu vaccine · Oct 1, 2024']);
  await main(page).getByRole('button', { name: /^Include \d+ private items?$/ }).click();
  await expect(sheet(page)).toContainText(['Sample A and Sample B · Jun 6, 2025 · from a claim · Sample vaccines A and B']);
});

test('with the app’s own copy of CDC’s table, which has none of the invented codes, each is named by its line’s words, else as no name given', async ({ page }) => {
  await page.unroute(TABLE);
  const read: number[] = [];
  page.on('response', (r) => void (r.url().endsWith('/app/tables/cvx.txt') && read.push(r.status())));
  // A folder with no vaccine from a claim does not read it.
  await go(page, `#/p/${ROBIN}/immunizations`);
  await expect(doses(page).locator('.row-meta').first()).toBeVisible();
  await expect(doses(page)).not.toContainText('from a claim');
  expect(read).toEqual([]);
  await lay(page, vaccineCase());
  await page.reload();
  const rows = doses(page).locator('.row');
  await expect(rows.locator('.row-title')).toHaveText(['SAMPLE VACCINE A', 'Vaccine, name not given', 'Sample vaccines A and B', 'Sample vaccine B', 'Sample flu vaccine']);
  // The counseling claim's vaccine line has no words: the clinic is the claim's.
  await expect(rows.nth(1).locator('.row-meta')).toHaveText('Sep 9, 2025 · from a claim · Example Clinic');
  await expect(rows.nth(0).locator('.row-meta')).toHaveText('Oct 2, 2025 · from a claim');
  expect(read).toEqual([200]);
});

test('a table of vaccine codes that stalls does not hold the folder back: the claims’ words name the vaccines, and Technical details says why', async ({ page }) => {
  await page.unroute(TABLE);
  // A request that never answers.
  await page.route(TABLE, () => undefined);
  await lay(page, vaccineCase());
  await go(page, `#/p/${ROBIN}/immunizations`);
  await expect(doses(page).locator('.row-title')).toHaveText(['SAMPLE VACCINE A', 'Vaccine, name not given', 'Sample vaccines A and B', 'Sample vaccine B', 'Sample flu vaccine']);
  const tech = doses(page).locator('details', { hasText: 'Technical details' });
  await tech.getByText('Technical details').click();
  await expect(tech.locator('p')).toHaveText(['CDC’s table of vaccine codes, tables/cvx.txt on this app’s site, has not arrived yet, so vaccines from claims are named by their claims’ words.']);
});

test('a table of vaccine codes that could not be read is read again when the app comes to the front, and the vaccines are named', async ({ page }) => {
  await page.unroute(TABLE);
  let refused = 0;
  let serve = false;
  await page.route(TABLE, (route) => {
    if (serve) return route.fulfill({ contentType: 'text/plain', body: INVENTED });
    refused += 1;
    return route.abort();
  });
  await lay(page, vaccineCase());
  await go(page, `#/p/${ROBIN}/immunizations`);
  await expect(doses(page).locator('.row-title').first()).toHaveText('SAMPLE VACCINE A');
  await expect(doses(page).locator('details', { hasText: 'Technical details' })).toContainText('could not be read, so vaccines from claims are named by their claims’ words');
  // The open app's own try comes on its next look, and fails too; with the clock standing still the next is never due.
  await expect.poll(() => refused).toBe(2);
  await expect(doses(page).locator('.row-title').first()).toHaveText('SAMPLE VACCINE A');
  // Only coming to the front reads it again now.
  serve = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(doses(page).locator('.row-title')).toHaveText(['Sample A', 'Sample A', 'Sample A and Sample B', 'Sample B', 'Sample flu vaccine']);
  await expect(doses(page).locator('details', { hasText: 'Technical details' })).toHaveCount(0);
  expect(refused).toBe(2);
  // The browser's word on the requests the test refused, and nothing else.
  expect(problems.filter((m) => m.includes('ERR_FAILED'))).toEqual(Array(2).fill('Failed to load resource: net::ERR_FAILED'));
  problems = problems.filter((m) => !m.includes('ERR_FAILED'));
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
