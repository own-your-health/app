import { expect, test, type Page } from '@playwright/test';
import { lay } from './lay';
import { fixture, medicineFiles } from '../test/helpers';

// Medicines as medrec 0.9.18 writes them (scripts/medicine-fixtures.mjs): Ash's
// lisinopril 20 mg, whose Aug 20 fill only a claim Ash marked private tells of,
// and Bea's omeprazole, private whole.

const people = fixture<{ people: { id: string; name: string }[] }>('medicines-0918/household.json').people;
const [ASH, BEA] = ['Ash Example', 'Bea Example'].map((n) => people.find((p) => p.name === n)!.id);
const index = (name: string) => fixture<{ records: { id: string; kind: string; date?: string }[] }>(`medicines-0918/${name}/index.json`);
const prescribed = (name: string, day: string) => index(name).records.find((r) => r.kind === 'medication' && r.date?.startsWith(day))!.id;

let problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-29T20:00:00Z'));
  await lay(page, medicineFiles());
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

const open = async (page: Page, path: string) => {
  await page.goto(`./?demo${path}`);
  await page.locator('main h1').first().waitFor();
};

test('a medicine’s page says its refills, when it runs out and the year’s cost, and marks the fill a private claim tells of', async ({ page }) => {
  await open(page, `#/p/${ASH}/m/${prescribed('Ash Example', '2026-07-20')}`);
  const main = page.locator('main');
  await expect(main.locator('h1')).toHaveText('Lisinopril 20 mg tablet');
  for (const text of ['1 of 2 refills left', 'Good until Jul 20, 2027', 'About Dec 1, 2026', '$21.00 for 3 fills']) await expect(main).toContainText(text);
  // Its next refill, Nov 24, is past: no refill to come is shown.
  await expect(main).not.toContainText('Next refill');
  await expect(main).not.toContainText('the next refill');
  const fills = main.locator('section', { has: page.getByRole('heading', { name: 'Fills' }) }).locator('.row');
  await expect(fills).toHaveCount(3);
  await expect(fills.nth(1)).toContainText('Aug 20, 2026');
  await expect(fills.nth(1)).toContainText('Private');
  await expect(fills.nth(0)).not.toContainText('Private');
});

test('Health, a screen everyone sees, gives a medicine’s supply and refills without the private fill, and nothing of one private whole', async ({ page }) => {
  await open(page, `#/health?who=${ASH}`);
  const twenty = page.locator('main a[href*="/m/"]', { hasText: 'Lisinopril 20 mg tablet' }).filter({ hasText: 'Take 1 tablet' });
  await expect(twenty).toContainText('runs out about Dec 1, 2026');
  await expect(twenty).toContainText('1 of 2 refills left');
  await page.goto('about:blank');
  await open(page, `#/health?who=${BEA}`);
  const omeprazole = page.locator('main a[href*="/m/"]', { hasText: 'Omeprazole' }).filter({ hasText: 'Take 1 capsule' });
  await expect(omeprazole).toContainText('Private');
  await expect(omeprazole).not.toContainText('runs out');
  await expect(omeprazole).not.toContainText('refill');
});

test('a pharmacy’s page lists each medicine once, opening its page', async ({ page }) => {
  await open(page, `#/p/${ASH}/provider/${prescribed('Ash Example', '2026-11-01')}/pharmacy`);
  const rows = page.locator('main section', { has: page.getByRole('heading', { name: 'Medicines' }) }).locator('a.row, .row a').filter({ hasText: 'Lisinopril' });
  await expect(rows).toHaveCount(2);
  for (const r of await rows.all()) await expect(r).toHaveAttribute('href', /\/m\//);
});
