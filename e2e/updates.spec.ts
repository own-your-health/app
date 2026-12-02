import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import { lay } from './lay';
import { changeFiles, fixture } from '../test/helpers';

// What changed in the records, as medrec 0.9.19 writes its history
// (scripts/change-fixtures.mjs): two imports for Ash and Bea, Ash's chart
// again on Nov 13, a letter filed Nov 15, and the Nov 12 A1c marked private.

const people = fixture<{ people: { id: string; name: string }[] }>('changes-0919/household.json').people;
const ASH = people.find((p) => p.name === 'Ash Example')!.id;
/** The A1c's name as the app shows it, which Updates must not show: it was marked private after it came. */
const A1C = 'A1c';

let problems: string[] = [];
test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-29T20:00:00Z'));
  await lay(page, changeFiles());
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

const open = async (page: Page, path: string) => {
  await page.goto(`./?demo${path}`);
  await page.locator('main h1').first().waitFor();
};

test('Home links to Updates, which lists a line for each day, person and source, newest first', async ({ page }) => {
  await open(page, '');
  await page.locator('main').getByRole('link', { name: /^Updates/ }).click();
  const main = page.locator('main');
  await expect(main.locator('h1')).toHaveText('Updates');
  const rows = main.locator('section', { has: page.getByRole('heading', { name: 'Recently' }) }).locator('.row');
  await expect(rows).toHaveCount(5);
  await expect(rows.nth(0)).toContainText('1 new paper for Ash');
  await expect(rows.nth(0)).toContainText('Papers filed on the Mac');
  await expect(rows.nth(1)).toContainText('1 diagnosis no longer listed as current');
  await expect(rows.nth(1)).toContainText('Example Health');
  await expect(main).not.toContainText(A1C);
});

test('a line’s page lists what changed and what medrec worked out, in words, and names nothing marked private since', async ({ page }) => {
  await open(page, '#/updates');
  await page.locator('main .row', { hasText: '1 diagnosis no longer listed as current' }).click();
  const main = page.locator('main');
  await expect(main.locator('h1')).toHaveText('Example Health');
  const changed = main.locator('section', { has: page.getByRole('heading', { name: 'Changed' }) });
  await expect(changed).toContainText('flag and value changed');
  await expect(changed).not.toContainText('fields.');
  const worked = main.locator('section', { has: page.getByRole('heading', { name: 'Worked out by medrec' }) });
  await expect(worked).toContainText('No longer listed as current · resolved by its source');
  await expect(worked).toContainText('Flagged high');
  await expect(main.getByRole('heading', { name: 'New' })).toHaveCount(0);
  await expect(main).not.toContainText(A1C);
});

test('the next visit puts what came since first, and Home says nothing is new', async ({ page }) => {
  await open(page, '#/updates');
  await page.reload();
  await page.locator('main h1').first().waitFor();
  await expect(page.locator('main')).toContainText('Nothing new since your last visit.');
  await open(page, '');
  await expect(page.locator('main').getByRole('link', { name: /^Updates/ })).toContainText('Nothing new');
});

test('the record Updates leaves out still has its own page', async ({ page }) => {
  const a1c = fixture<{ records: { id: string; kind: string; date?: string }[] }>('changes-0919/Ash Example/index.json').records.find((r) => r.kind === 'result' && r.date?.startsWith('2026-11-12'))!.id;
  await open(page, `#/p/${ASH}/r/${a1c}`);
  await expect(page.locator('main')).toContainText('Blood sugar (A1c)');
});

test('What’s new lists what changed in the app, newest first, and is marked New in the menu until it is opened', async ({ page }) => {
  await open(page, '');
  await page.getByRole('button', { name: /^Menu/ }).click();
  const item = page.locator('.menu-item', { hasText: 'What’s new' });
  await expect(item).toContainText('New');
  await item.click();
  const main = page.locator('main');
  await expect(main.locator('h1')).toHaveText('What’s new');
  await expect(main).toContainText('Updates says what changed in the records');
  await page.reload();
  await page.locator('main h1').first().waitFor();
  await page.getByRole('button', { name: /^Menu/ }).click();
  await expect(page.locator('.menu-item', { hasText: 'What’s new' })).not.toContainText('New');
});

test('every month medrec lists is a link, and a line’s page names its month', async ({ page }) => {
  await open(page, '#/updates');
  await page.locator('main').getByRole('link', { name: 'November 2026' }).click();
  await expect(page.locator('main h1')).toHaveText('November 2026');
  await expect(page.locator('main .row')).toHaveCount(5);
  await page.locator('main .row', { hasText: '1 diagnosis no longer listed as current' }).click();
  await expect(page).toHaveURL(/#\/updates\/p_\w+\/g_\w+\?month=2026-11$/);
});

test('a month is a link only where something in it is not private', async ({ page }) => {
  // Ash's history as medrec would list two older months: one whose changes were all private, one with an open change.
  const files = changeFiles();
  const was = Object.keys(files).find((f) => new RegExp(`^views/${ASH}/changes\\.[0-9a-f]{12}\\.json$`).test(f))!;
  const index = JSON.parse(files[was]!) as { months: unknown[] };
  const none = { added: {}, changed: {}, derived: {} };
  index.months.push({ month: '2026-10', at: '2026-10-20T20:00:00Z', counts: { added: { result: 1 }, changed: {}, derived: {} }, open: none });
  index.months.push({ month: '2026-09', at: '2026-09-20T20:00:00Z', counts: { added: { result: 1 }, changed: {}, derived: {} }, open: { added: { result: 1 }, changed: {}, derived: {} } });
  const text = JSON.stringify(index);
  const md5 = createHash('md5').update(text).digest('hex');
  const views = JSON.parse(files['views/views.json']!) as { people: Record<string, { files: Record<string, string> }> };
  views.people[ASH]!.files['changes.json'] = md5;
  const rest = Object.fromEntries(Object.entries(files).filter(([f]) => f !== was));
  await lay(page, { ...rest, [`views/${ASH}/changes.${md5.slice(0, 12)}.json`]: text, 'views/views.json': JSON.stringify(views) });
  await open(page, '#/updates');
  const months = page.locator('main .card-all').getByRole('link');
  await expect(months).toHaveText(['November 2026', 'September 2026']);
  // Its address still opens, and says only that nothing is listed.
  await open(page, '#/updates?month=2026-10');
  await expect(page.locator('main')).not.toContainText('private');
});

test('a month whose file has not arrived says whose, shows the rest, and Updates names it', async ({ page }) => {
  const files = changeFiles();
  const month = Object.keys(files).find((f) => f.startsWith(`views/${ASH}/changes-2026-11.`))!;
  await lay(page, Object.fromEntries(Object.entries(files).filter(([f]) => f !== month)));
  await open(page, '#/updates?month=2026-11');
  const main = page.locator('main');
  const said = 'November 2026: Ash’s changes couldn’t be read (medrec’s history has not arrived yet).';
  await expect(main.getByRole('status').filter({ hasText: 'couldn’t' })).toHaveText(said);
  // Bea's lines of the month were read.
  await expect(main.locator('.row')).toHaveCount(2);
  await main.getByRole('button', { name: 'Read again' }).click();
  await expect(main.getByRole('status').filter({ hasText: 'couldn’t' })).toHaveText(said);
  await open(page, '#/updates');
  await expect(main).toContainText('Some updates aren’t listed yet. Ash’s for November 2026: medrec’s history has not arrived yet.');
});
