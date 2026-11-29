import { createHash } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { lay } from './lay';
import { fixture, sourceBillFiles } from '../test/helpers';

// A portal's own bills and payments, as medrec 0.9.15 writes them
// (scripts/source-bill-fixtures.mjs): Ash's Sep 3 bill, $10.00 of $30.00
// left, with its statement; a balanced Sep 17 bill; $40.00 paid at an Oct 8
// visit whose claim says $25.00, marked private; $20.00 toward an Oct 20 visit
// with no bill; a $15.00 subscription in the month of a private Nov 12 visit.

const ASH = fixture<{ people: { id: string; name: string }[] }>('source-bills/household.json').people.find((p) => p.name === 'Ash Example')!.id;
const RECORDS = fixture<{ records: { id: string; kind: string; date?: string }[] }>('source-bills/Ash Example/index.json').records;
const record = (kind: string, day: string) => RECORDS.find((r) => r.kind === kind && r.date?.startsWith(day))!.id;
const EVENTS_FILE = readdirSync(join('test', 'fixtures', 'source-bills', 'views', ASH)).find((f) => f.startsWith('events.'))!;
const EVENTS = fixture<{ events: { id: string; start: string }[] }>(`source-bills/views/${ASH}/${EVENTS_FILE}`).events;
const visit = (day: string) => EVENTS.find((e) => e.start.startsWith(day))!.id;

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-29T20:00:00Z'));
  await lay(page, sourceBillFiles());
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

/**
 * bills.json with one bill's row changed, under a name of its own, as medrec
 * names a changed view, so none is read from the app's copy of another.
 */
function billWith(id: string, state: Record<string, unknown>): Record<string, string> {
  const bills = readdirSync(join('test', 'fixtures', 'source-bills', 'views', ASH)).find((f) => f.startsWith('bills.'))!;
  const view = fixture<{ bills: Record<string, Record<string, unknown>> }>(`source-bills/views/${ASH}/${bills}`);
  Object.assign(view.bills[id]!, state);
  const body = JSON.stringify(view);
  const hash = createHash('md5').update(body).digest('hex');
  const views = fixture<{ people: Record<string, { files: Record<string, string> }> }>('source-bills/views/views.json');
  views.people[ASH]!.files['bills.json'] = hash;
  return { 'views/views.json': JSON.stringify(views), [`views/${ASH}/bills.${hash.slice(0, 12)}.json`]: body };
}

const go = (page: Page, path: string) => page.goto(`./?demo${path}`);
const main = (page: Page) => page.locator('main');
const card = (page: Page, title: string | RegExp) => main(page).locator('.card', { has: page.locator('.card-head h2', { hasText: title }) });

test('a portal’s bill opens as what it billed and asks, its statement and what is left, with no Mark paid', async ({ page }) => {
  await go(page, `#/p/${ASH}/r/${record('bill', '2026-09-03')}`);
  await expect(main(page).locator('h1')).toHaveText('Example Health');
  await expect(main(page)).toContainText('$10.00 left');
  await expect(main(page)).toContainText('You are responsible for');
  await expect(main(page).locator('.kv-row', { hasText: 'You paid' })).toHaveText('You paid$20.00 on Sep 22, 2026');
  await expect(main(page)).not.toContainText('The bill says paid');
  await expect(main(page)).toContainText('Example Health records the payments on this bill, so it is paid there');
  await expect(main(page).getByRole('button', { name: /Mark paid/ })).toHaveCount(0);
  await expect(card(page, 'Statements').locator('.row')).toHaveCount(1);
  await card(page, 'For the visit').getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`#/p/${ASH}/e/${visit('2026-09-03')}`));
  await expect(card(page, 'Bills and payments')).toContainText('Bill from Example Health');
});

test('a payment opens as how much, when and what each part of it paid', async ({ page }) => {
  await go(page, `#/p/${ASH}/r/${record('payment', '2026-11-01')}`);
  await expect(main(page)).toContainText('$15.00');
  await expect(main(page)).toContainText('Nov 1, 2026 to Nov 30, 2026');
  await expect(card(page, 'What it paid').locator('.row')).toHaveCount(1);
});

test('a visit with a payment and no bill says what is left of its share', async ({ page }) => {
  await go(page, `#/p/${ASH}/e/${visit('2026-10-20')}`);
  const bills = card(page, 'Bills and payments');
  await expect(bills).toContainText('Payment to Example Health');
  await expect(bills).toContainText('$20.00 paid Oct 20, 2026');
  await expect(bills).toContainText('No bill from Example Health filed yet, for the $30.00 left of the $50.00 its claim says you owe.');
  await expect(main(page).locator('.event-settled')).toContainText('$30.00 not billed yet');
});

test('Worth a call lists Ash’s payment above the claim and the subscription, and everyone’s neither, both private', async ({ page }) => {
  await go(page, `#/money/calls?who=${ASH}`);
  await expect(card(page, 'Paid at a visit')).toContainText('paid $40.00; the claims say you owe $25.00');
  await expect(card(page, 'Paid by a subscription')).toContainText('a subscription of $15.00 for Nov 1, 2026 to Nov 30, 2026; the claim says you owe $10.00');
  await go(page, '#/money/calls');
  await expect(main(page).locator('h1')).toHaveText('Worth a call');
  await expect(card(page, 'Paid at a visit')).toHaveCount(0);
  await expect(card(page, 'Paid by a subscription')).toHaveCount(0);
});

test('Bills lists the portal’s bill once, beside its claim, and the share a payment did not meet', async ({ page }) => {
  await go(page, `#/money/bills?who=${ASH}`);
  await expect(card(page, 'Due now')).toContainText('$20.00 of $30.00 paid');
  await expect(card(page, 'Due now')).toContainText('Matches the claim');
  await expect(card(page, 'Due now').getByRole('link', { name: 'The bill' })).toHaveAttribute('href', `#/p/${ASH}/r/${record('bill', '2026-09-03')}`);
  await expect(card(page, /^Paid$/)).toContainText('payment Sep 25, 2026');
  await expect(card(page, /^Paid$/)).toContainText('a payment in the provider’s records');
  await expect(card(page, 'Not billed yet')).toContainText('$30.00');
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
  }
});

test('a statement a portal’s bill lists links back to it, with what is left', async ({ page }) => {
  const statement = fixture<{ documents: { id: string; doc_type: string }[] }>('source-bills/Ash Example/index.json').documents.find((d) => d.doc_type === 'bill')!.id;
  await go(page, `#/p/${ASH}/r/${statement}`);
  await expect(main(page)).toContainText('Example Health’s bill, $10.00 left to pay');
  await main(page).getByRole('link', { name: 'Example Health’s bill' }).click();
  await expect(page).toHaveURL(new RegExp(`#/p/${ASH}/r/${record('bill', '2026-09-03')}`));
});

test('a provider’s page counts what a payment paid toward a share with no bill', async ({ page }) => {
  await go(page, `#/p/${ASH}/provider/${record('claim', '2026-10-20')}/provider`);
  await expect(main(page)).toContainText('Not billed yet');
  await expect(main(page)).not.toContainText('$60.00');
  await expect(main(page)).toContainText('$40.00');
});

test('a mark waiting on a statement a portal’s bill lists shows on the bill, not counted, open, paid or cancelled', async ({ page }) => {
  const statement = fixture<{ documents: { id: string; doc_type: string }[] }>('source-bills/Ash Example/index.json').documents.find((d) => d.doc_type === 'bill')!.id;
  const checkup = record('bill', '2026-09-03');
  const waiting = {
    '_requests/20261128T120000Z_x_abcdefghijklmnopqrst.json': JSON.stringify({ schema: 'medrec-request/v1', id: 'x_abcdefghijklmnopqrst', requested_at: '2026-11-28T12:00:00Z', requested_by: { name: 'Another device' }, app: { name: 'own-your-health-app', version: '0.1.0' }, paid: { person: ASH, document: statement, on: '2026-11-27', amount: '10.00' } }),
  };
  const cases: [string, Record<string, unknown>][] = [
    ['paid', { status: 'balanced', amount_due: '0.00', left: '0.00', settled: true }],
    ['cancelled', { status: 'cancelled' }],
    ['open', {}],
  ];
  for (const [name, state] of cases) {
    await lay(page, { ...sourceBillFiles(), ...billWith(checkup, state), ...waiting });
    // A new page each time: going to the same address with another hash would keep the folder already read.
    await page.goto('about:blank');
    await go(page, `#/p/${ASH}/r/${checkup}`);
    const line = main(page).locator('.mark-line');
    await expect(line, name).toContainText('$10.00 marked paid, Nov 27, 2026, not counted: Example Health’s own records say what is paid on this bill. Waiting for the Mac.');
    await expect(main(page).locator('.chip').first(), name).toHaveText({ open: '$10.00 left', paid: 'Paid', cancelled: 'Cancelled' }[name]!);
  }
});

test('a portal’s bill paid more than once lists each payment and the total, and the bill’s own figure where it differs', async ({ page }) => {
  const checkup = record('bill', '2026-09-03');
  const paid = [
    { from: 'payment', record: record('payment', '2026-09-22'), on: '2026-09-22', amount: '20.00', currency: 'USD' },
    { from: 'household', on: '2026-10-01', amount: '10.00', currency: 'USD' },
  ];
  await lay(page, { ...sourceBillFiles(), ...billWith(checkup, { paid, paid_total: '30.00', left: '0.00', settled: true }) });
  await go(page, `#/p/${ASH}/r/${checkup}`);
  await expect(main(page).locator('.kv-row', { hasText: 'You paid' })).toHaveText('You paid$20.00 on Sep 22, 2026$10.00 on Oct 1, 2026, marked paid$30.00 in all');
  // The bill itself says $20.00 was paid, which is not what the payments come to.
  await expect(main(page).locator('.kv-row', { hasText: 'The bill says paid' })).toHaveText('The bill says paid$20.00');
});

test('a portal’s bill with a payment whose amount was not read gives no total, and keeps the bill’s own figure', async ({ page }) => {
  const checkup = record('bill', '2026-09-03');
  const paid = [
    { from: 'payment', record: record('payment', '2026-09-22'), on: '2026-09-22', amount: '20.00', currency: 'USD' },
    { from: 'household', on: '2026-10-01', currency: 'USD' },
  ];
  await lay(page, { ...sourceBillFiles(), ...billWith(checkup, { paid }) });
  await go(page, `#/p/${ASH}/r/${checkup}`);
  await expect(main(page).locator('.kv-row', { hasText: 'You paid' })).toHaveText('You paid$20.00 on Sep 22, 2026Amount not read on Oct 1, 2026, marked paid');
  await expect(main(page).locator('.kv-row', { hasText: 'The bill says paid' })).toHaveText('The bill says paid$20.00');
});

