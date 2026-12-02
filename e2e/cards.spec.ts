import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { lay } from './lay';
import { cardFiles, fixture } from '../test/helpers';

// Card charges as medrec 0.9.20 keeps them (scripts/card-fixtures.mjs): $30.00
// paid Ash's Sep 3 visit, $50.00 the Oct 20 visit, $10.00 the Nov 12 visit
// the household marked private, and $45.00 fits Ash's Sep 3 and Bea's Sep 10
// visits both, so it paid none. The card ends 4321.

const people = fixture<{ people: { id: string; name: string }[] }>('cards-0920/household.json').people;
const ASH = people.find((p) => p.name === 'Ash Example')!.id;
const BEA = people.find((p) => p.name === 'Bea Example')!.id;
const EVENTS_FILE = readdirSync(join('test', 'fixtures', 'cards-0920', 'views', ASH)).find((f) => f.startsWith('events.'))!;
const EVENTS = fixture<{ events: { id: string; start: string }[] }>(`cards-0920/views/${ASH}/${EVENTS_FILE}`).events;
const visit = (day: string) => EVENTS.find((e) => e.start.startsWith(day))!.id;

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-29T20:00:00Z'));
  await lay(page, cardFiles());
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

const go = (page: Page, path: string) => page.goto(`./?demo${path}`);
const main = (page: Page) => page.locator('main');
const card = (page: Page, title: string | RegExp) => main(page).locator('.card', { has: page.locator('.card-head h2', { hasText: title }) });

test('a visit a card charge paid shows the charge, and is paid', async ({ page }) => {
  await go(page, `#/p/${ASH}/e/${visit('2026-09-03')}`);
  const bills = card(page, 'Bills and payments');
  const charge = bills.locator('.row', { hasText: 'Card charge at Example Health' });
  await expect(charge).toContainText('$30.00 paid Sep 5, 2026 · card ending 4321 · from the household’s card');
  await expect(bills).not.toContainText('No bill from');
  // A charge has no page of its own.
  await expect(charge.getByRole('link')).toHaveCount(0);
});

test('the private visit’s own page shows its charge', async ({ page }) => {
  await go(page, `#/p/${ASH}/e/${visit('2026-11-12')}`);
  await expect(card(page, 'Bills and payments').locator('.row', { hasText: 'Card charge at Example Health' })).toContainText('$10.00 paid Nov 14, 2026');
});

test('a charge that paid no visit is worth a call on its person’s Money, and on no shared screen', async ({ page }) => {
  await go(page, `#/money/calls?who=${ASH}`);
  const calls = card(page, 'Card charges that paid no visit');
  await expect(calls.locator('.row')).toHaveCount(1);
  await expect(calls.locator('.row')).toContainText('charged $45.00 Sep 12, 2026 · card ending 4321 · another person’s visits there fit it too');
  await go(page, `#/money/calls?who=${BEA}`);
  await expect(card(page, 'Card charges that paid no visit').locator('.row')).toHaveCount(1);
  await go(page, '#/money/calls');
  await expect(card(page, 'Card charges that paid no visit')).toHaveCount(0);
});

test('no shared screen shows a card charge, or the card’s digits', async ({ page }) => {
  for (const path of ['#/', '#/money', '#/money/bills', '#/money/calls', '#/money/events', '#/calendar?view=list', '#/calendar?month=2026-09', '#/costs', '#/updates']) {
    await go(page, path);
    await expect(main(page).locator('h1').first(), path).toBeVisible();
    await expect(main(page), path).not.toContainText('4321');
    await expect(main(page), path).not.toContainText(/card charge/i);
  }
});

test('a search never finds a card charge, by its title or its digits', async ({ page }) => {
  for (const q of ['card charge', '45.00', '4321']) {
    await go(page, `#/search?q=${encodeURIComponent(q)}`);
    await expect(main(page).locator('p[aria-live]').filter({ hasText: /matches?\./ }), q).toHaveText(/^0 matches\./);
  }
});
