import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { lay } from './lay';
import { fixture, planFiles } from '../test/helpers';

// Bills on payment plans, as medrec 0.12.0 writes them
// (scripts/plan-fixtures.mjs).

const people = fixture<{ people: { id: string; name: string }[] }>('plans-0120/household.json').people;
const ASH = people.find((p) => p.name === 'Ash Example')!.id;
const BEA = people.find((p) => p.name === 'Bea Example')!.id;
const view = <T>(who: string, name: string) => fixture<T>(`plans-0120/views/${who}/${readdirSync(join('test', 'fixtures', 'plans-0120', 'views', who)).find((f) => f.startsWith(`${name}.`))}`);
const billFor = (who: string, amount: string) => Object.entries(view<{ bills: Record<string, { amount_due: string; event?: string }> }>(who, 'bills').bills).find(([, b]) => b.amount_due === amount)!;
const [HOSPITAL, hospital] = billFor(ASH, '130.00');
const [LATER] = billFor(ASH, '70.00');
const [BEAS] = billFor(BEA, '60.00');

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-29T20:00:00Z'));
  await lay(page, planFiles());
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

const go = (page: Page, path: string) => page.goto(`./?demo${path}`);
const main = (page: Page) => page.locator('main');
const card = (page: Page, title: string | RegExp) => main(page).locator('.card', { has: page.locator('.card-head h2', { hasText: title }) });

test('Bills lists a plan apart from what is unpaid, and a private one only on its person’s own', async ({ page }) => {
  await go(page, '#/money/bills');
  const plans = card(page, 'On a payment plan');
  await expect(plans.locator('.row')).toHaveCount(2);
  await expect(plans).toContainText('$60.00 of $130.00 paid · $70.00 left · no payment seen yet for about Oct 15, 2026, about Nov 15, 2026 · next $10.00 about Dec 15, 2026');
  await expect(main(page)).not.toContainText('Example Dental');
  // The later statement its plan pays is in no list.
  await expect(main(page)).not.toContainText('$70.00 due');
  await expect(card(page, 'Check before paying').locator('.row')).toHaveCount(1);
  await go(page, `#/money/bills?who=${ASH}`);
  await expect(card(page, 'On a payment plan').locator('.row', { hasText: 'Example Dental' })).toContainText('Private');
});

test('a missed payment is on Home and worth a call, for what was missed', async ({ page }) => {
  await go(page, '#/');
  const missed = card(page, 'Bills').locator('.row', { hasText: 'Missed payment' });
  await expect(missed).toHaveCount(1);
  await expect(missed).toContainText('due about Oct 10, 2026');
  await expect(missed).toContainText('$20.00');
  await missed.getByRole('link').first().click();
  const call = main(page).locator(`[data-bill="${BEAS}"]`);
  await expect(call).toBeFocused();
  await expect(call).toContainText('The card shows no charge for the payment due about Oct 10, 2026.');
  await expect(call).toContainText('I have a payment plan with you');
});

test('a planned bill’s page has each payment and what paid it, and the other bill it pays links to it', async ({ page }) => {
  await go(page, `#/p/${ASH}/r/${HOSPITAL}`);
  const plan = card(page, 'Payment plan');
  await expect(plan.locator('tbody tr')).toHaveText([/Aug 15, 2026\$30\.00Aug 15, 2026, receipt/, /about Sep 15, 2026\$30\.00Sep 16, 2026, card charge/, /about Oct 15, 2026\$30\.00No payment seen yet/, /about Nov 15, 2026\$30\.00No payment seen yet/, /about Dec 15, 2026\$10\.00To come/]);
  await expect(plan.getByRole('link', { name: 'The plan’s agreement' })).toBeVisible();
  await go(page, `#/p/${ASH}/r/${LATER}`);
  await expect(card(page, 'Payment plan')).toContainText('pays this bill too. Don’t add the two up.');
  await card(page, 'Payment plan').getByRole('link').click();
  await expect(card(page, 'Payment plan').locator('tbody tr')).toHaveCount(5);
});

test('Mark paid on a planned bill starts from its earliest payment with none known', async ({ page }) => {
  await go(page, `#/p/${ASH}/r/${HOSPITAL}`);
  await main(page).getByRole('button', { name: /^Mark paid: Example Hospital, .*\$30\.00$/ }).click();
  await expect(page.getByLabel('Amount')).toHaveValue('30.00');
  await expect(page.getByText('$40.00 of $70.00 would be left to pay.')).toBeVisible();
  await expect(page.getByText('Mark one payment of it at a time')).toBeVisible();
  // The bill the plan also pays is not marked by itself.
  await go(page, `#/p/${ASH}/r/${LATER}`);
  await expect(card(page, 'Payment plan')).toBeVisible();
  await expect(main(page).getByRole('button', { name: /^Mark paid/ })).toHaveCount(0);
});

test('the visit says its bill is on a plan, not that it is due', async ({ page }) => {
  expect(hospital.event).toBeTruthy();
  await go(page, `#/p/${ASH}/e/${hospital.event}`);
  await expect(main(page).locator('.event-settled')).toContainText('On a payment plan · $60.00 of $130.00 paid');
  await expect(card(page, 'Bills and payments')).toContainText('$130.00 asked');
  await expect(card(page, 'Bills and payments')).not.toContainText('due by');
});

test('no screen says the plan’s card digits', async ({ page }) => {
  for (const path of ['#/', '#/money', '#/money/bills', `#/money/bills?who=${ASH}`, `#/money/calls?who=${ASH}`, `#/p/${ASH}/r/${HOSPITAL}`, `#/p/${BEA}/r/${BEAS}`]) {
    await go(page, path);
    await expect(main(page).locator('h1').first(), path).toBeVisible();
    await expect(main(page), path).not.toContainText('4321');
  }
});

test('the pages with a plan fit the screen', async ({ page }) => {
  for (const path of ['#/', '#/money', '#/money/bills', '#/money/calls', `#/p/${ASH}/r/${HOSPITAL}`]) {
    await go(page, path);
    await expect(main(page).locator('h1').first(), path).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
  }
});
