import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { ROBIN, SAM } from '../test/sample';

// The costs screen over the sample household, through the production build
// and its Content-Security-Policy. Any console error or policy violation fails.

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(String(e)));
  // Plan years are counted from today, so the clock is fixed.
  await page.clock.setFixedTime(new Date('2026-11-22T20:00:00Z'));
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

test('costs this plan year across everyone, by month and by person, and down to one month and back', async ({ page }) => {
  // Home's line for the year's money, then Money's way to the costs.
  await page.goto('./?demo');
  const line = page.locator('.money-line');
  await expect(line.locator('.row-title')).toHaveText('Your share this plan year');
  await expect(line.locator('.row-aside')).toHaveText('$497.86');
  await line.getByRole('link').click();
  await page.getByRole('link', { name: 'Costs by month and by person' }).click();
  await expect(page).toHaveURL(/#\/costs$/);
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Money' })).toHaveAttribute('aria-current', 'page');
  await expect(page.locator('main h1')).toHaveText('Costs');

  const summary = page.locator('.card', { has: page.locator('.card-head h2', { hasText: 'This plan year, everyone' }) });
  // Everyone's totals count Sam's private claim, as Money's and Home's do, and name nothing of it.
  await expect(page.locator('.private-line')).toHaveText('Totals count everyone’s care, private care too, without naming any. Choose a person to see where it went, each claim and its lines.');
  await expect(summary.locator('.glance-answer')).toHaveText('$497.86 your share');
  await expect(summary.locator('.totals')).toHaveText('Billed $5,199.60; Plan allowed $2,169.55; Plan paid $1,671.69; Your share $497.86');
  await expect(summary).toContainText('13 claims, 20 lines. Your share is deductible $221.00, copay $65.00, coinsurance $211.86.');
  // The plans and their years come from the claims a shared screen may list.
  await expect(summary.locator('.plan-note')).toHaveText(
    'Plan years: Example Care Plan, Jul 1, 2026 to Jun 30, 2027; Example Health Plan and Example Pharmacy Benefits, 2026. Example Care Plan: plan year from your plan’s claims. Example Health Plan and Example Pharmacy Benefits: plan year assumed to be the calendar year; your plans’ records don’t say. Set when your plan year starts',
  );
  await expect(summary.getByRole('button', { name: 'Download CSV' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'This plan year' })).toHaveAttribute('aria-pressed', 'true');

  // Nothing that names a provider, a kind of care, a code or a claim: its rows would leave the private claim out.
  await expect(page.locator('.card', { hasText: 'Deductible and out-of-pocket' })).toHaveCount(0);
  await expect(page.locator('.card', { hasText: 'Same service, different prices' })).toHaveCount(0);
  await expect(page.locator('.card-head h2', { hasText: /claims?$/ })).toHaveCount(0);

  // Every month of the plan years so far, the quiet ones too, each a link to its month.
  const months = page.getByRole('group', { name: 'Plan paid and your share by month' }).getByRole('link');
  await expect(months).toHaveCount(11);
  const october = page.getByRole('link', { name: 'Oct 2026: plan paid $298.19, your share $148.26. Show its lines.' });
  await expect(october).toBeVisible();

  // By person, each all in; no other way to break it down.
  const went = page.locator('.card', { hasText: 'Where it went' });
  await expect(went.locator('.row-title')).toHaveText(['Sam', 'Robin', 'Alex']);
  await expect(went.locator('.row-aside')).toHaveText(['$354.90', '$112.96', '$30.00']);
  await expect(went.getByRole('group', { name: 'Break down by' })).toHaveCount(0);

  await october.click();
  await expect(page).toHaveURL(/#\/costs\?only=month%3A2026-10$/);
  await expect(page.getByRole('link', { name: 'Month: Oct 2026. Remove this filter.' })).toBeVisible();
  await expect(summary.locator('.glance-answer')).toHaveText('$148.26 your share');
  await expect(went.locator('.row-title')).toHaveText(['Robin', 'Sam']);
  await page.goBack();
  await expect(page).toHaveURL(/#\/costs$/);
  await expect(summary.locator('.glance-answer')).toHaveText('$497.86 your share');

  // A calendar year, for taxes; a screen reader hears what the page now shows.
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: '2025' }).click();
  await expect(page).toHaveURL(/period=2025/);
  const y2025 = page.locator('.card', { has: page.locator('.card-head h2', { hasText: '2025, everyone' }) });
  await expect(y2025.locator('.glance-answer')).toHaveText('$51.18 your share');
  await expect(page.getByRole('status')).toHaveText('2025, everyone: $51.18 your share, 3 claims, by person.');
  await expect(y2025).toContainText('A tax return counts what was paid in the year');
  await expect(page.getByRole('group', { name: 'Plan paid and your share by month' }).getByRole('link')).toHaveCount(12);
});

test('a person’s costs break down by provider or kind of care, and keep the keyboard on the choice', async ({ page }) => {
  await page.goto('./?demo#/costs');
  await page.locator('.card', { hasText: 'Where it went' }).locator('.row', { hasText: 'Sam' }).locator('a').first().click();
  await expect(page).toHaveURL(new RegExp(`#/costs\\?only=person%3A${SAM}$`));
  const went = page.locator('.card', { hasText: 'Where it went' });
  await expect(went.getByRole('group', { name: 'Break down by' }).getByRole('button')).toHaveText(['Provider', 'Kind of care']);
  const byKind = went.getByRole('button', { name: 'Kind of care' });
  await byKind.focus();
  await page.keyboard.press('Enter');
  await expect(went.getByRole('button', { name: 'Kind of care' })).toBeFocused();
  await expect(went.getByRole('button', { name: 'Kind of care' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(new RegExp(`#/costs\\?by=category&only=person%3A${SAM}$`));
  await expect(page.getByRole('status')).toHaveText('This plan year, Sam: $354.90 your share, 6 claims, by kind of care.');
  await expect(page.locator('.private-line')).toHaveCount(0);
});

test('each claim leads with what it says you owe, and a line the plan left out is listed, not owed', async ({ page }) => {
  await page.goto(`./?demo#/costs?only=person:${SAM}`);
  const claims = page.locator('.card', { has: page.locator('.card-head h2', { hasText: /^6 claims$/ }) });
  // Sam's endoscopy: the doctors' claim also lists a look without a biopsy, which the plan does not count.
  const visit = claims.locator('.row', { hasText: 'Example Digestive Health' });
  await expect(visit.locator('.row-meta')).toHaveText('Sep 16, 2026 · Example Digestive Health');
  await expect(visit.locator('.row-aside')).toHaveText('$116.20');
  await expect(visit.locator('.totals')).toHaveText('Billed $690.00; Plan allowed $262.00; Plan paid $145.80; You owe $116.20');
  await expect(visit.locator('.claim-lines li')).toHaveText(['Upper endoscopy with biopsy · CPT 43239your share $116.20', 'Upper endoscopy, look only · CPT 43235Left out by the plan, not owed']);
  const listed = (await claims.locator('.row').allTextContents()).join('\n');
  expect(listed).not.toContain('$410.00');
  expect(listed).not.toContain('Not split by line');

  // Its page leads with the same, and says the same of the line.
  await visit.locator('a.row-main').click();
  await expect(page.locator('main h1')).toHaveText('Upper endoscopy with biopsy');
  await expect(page.locator('.result-value')).toHaveText('You owe $116.20');
  const lines = page.locator('.card', { has: page.locator('.card-head h2', { hasText: /^2 lines$/ }) });
  const left = lines.locator('.row', { has: page.locator('.row-title', { hasText: /^Upper endoscopy, look only$/ }) });
  await expect(left.locator('.chip')).toHaveText('Left out');
  await expect(left.locator('.claim-amounts')).toHaveText('Left out by the plan, not owed: the claim’s totals do not count this line. Billed $410.00.');
  await expect(left.locator('.claim-notes')).toHaveText('The plan’s note: B2 -- Included in the payment for another procedure of the same day.');
  await expect(lines).not.toContainText('Not covered $410.00');

  // A claim of one line names its code beside the claim.
  await page.goto(`./?demo#/costs?only=person:${ROBIN}`);
  await expect(page.locator('.card', { has: page.locator('.card-head h2', { hasText: /^\d+ claims$/ }) }).locator('.row', { has: page.locator('.row-title', { hasText: /^Office visit$/ }) }).first().locator('.row-meta')).toHaveText('Nov 18, 2026 · Example Health · CPT 99213');
});

test('one code’s prices, across providers and dates', async ({ page }) => {
  await page.goto(`./?demo#/costs?period=all&only=person:${SAM}`);
  const same = page.locator('.card', { hasText: 'Same service, different prices' });
  const scope = same.locator('.row', { hasText: 'CPT 43239' });
  await expect(scope).toContainText('Upper endoscopy with biopsy');
  await expect(scope).toContainText('CPT 43239 · 2 times at 2 providers');
  await expect(scope.locator('.row-aside')).toHaveText('$262.00 to $905.00');
  await scope.locator('a').first().click();
  await expect(page).toHaveURL(new RegExp(`#/costs\\?period=all&only=person%3A${SAM}&only=code%3ACPT%3A43239$`));

  const each = page.locator('.card', { hasText: 'What it cost each time' });
  await expect(each.locator('.glance-answer')).toHaveText('$262.00 to $905.00 allowed');
  await expect(each.locator('.row')).toHaveCount(2);

  // Each time opens its claim.
  await each.locator('.row', { hasText: 'Example Digestive Health' }).locator('a').first().click();
  await expect(page.locator('main h1')).toHaveText('Upper endoscopy with biopsy');
  await page.goBack();
  await page.getByRole('link', { name: 'Code: Upper endoscopy with biopsy (CPT 43239). Remove this filter.' }).click();
  await expect(page).toHaveURL(new RegExp(`#/costs\\?period=all&only=person%3A${SAM}$`));
  await expect(page.locator('.card', { hasText: 'Same service, different prices' })).toBeVisible();
});

test('the lines download as CSV, without leaving the page', async ({ page }) => {
  await page.goto(`./?demo#/costs?only=person:${ROBIN}`);
  await expect(page.locator('.card-head h2', { hasText: 'This plan year, Robin' })).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download CSV' }).click()]);
  expect(download.suggestedFilename()).toBe('costs-plan.csv');
  await expect(page.getByRole('status')).toHaveText('Saved costs-plan.csv.');
  const text = (await readFile((await download.path())!, 'utf8')).replace(/^\uFEFF/, '');
  const rows = text.trimEnd().split('\r\n');
  expect(rows[0]).toBe('Date,Person,Provider,Insurer,Plan year,Service,Code,Code system,Kind of care,Billed,Allowed,Plan paid,Deductible,Copay,Coinsurance,Not covered,You owe,Claim,Left out by the plan,Revenue code');
  expect(rows).toHaveLength(10);
  expect(rows[1]).toMatch(/^2026-11-18,Robin,Example Health,Example Health Plan,2026-01-01 to 2026-12-31,Office visit,99213,CPT,Visit,180\.00,112\.50,87\.50,/);
  await expect(page.locator('main h1')).toHaveText('Costs');
});

test('a person’s costs, from their claims', async ({ page }) => {
  // Sam's old claims address opens Sam's Money, which leads to every claim of Sam's.
  await page.goto(`./?demo#/p/${SAM}/claims`);
  await expect(page).toHaveURL(new RegExp(`#/money\\?who=${SAM}$`));
  await page.getByRole('link', { name: 'Every claim, by provider, kind of care and month' }).click();
  await expect(page).toHaveURL(new RegExp(`#/costs\\?only=person%3A${SAM}$`));
  await expect(page.getByRole('group', { name: 'Whose costs' }).getByRole('link', { name: 'Sam' })).toHaveAttribute('aria-current', 'true');
  await expect(page.locator('.card', { has: page.locator('.card-head h2', { hasText: 'This plan year, Sam' }) }).locator('.glance-answer')).toHaveText('$354.90 your share');
  // A person's breakdown is by provider or kind of care.
  await expect(page.locator('.card', { hasText: 'Where it went' }).getByRole('button')).toHaveText(['Provider', 'Kind of care']);
  await page.getByRole('group', { name: 'Whose costs' }).getByRole('link', { name: 'Everyone' }).click();
  await expect(page).toHaveURL(/#\/costs$/);
});

test('choices that match nothing say so, and everyone’s view takes no choice that names', async ({ page }) => {
  await page.goto(`./?demo#/costs?only=person:${ROBIN}&only=provider:nowhere`);
  await expect(page.locator('main')).toContainText('No claim lines match these choices.');
  await page.getByRole('link', { name: 'Show every line' }).click();
  await expect(page.locator('.card', { has: page.locator('.card-head h2', { hasText: 'This plan year, Robin' }) })).toBeVisible();
  // An old address with a provider on everyone's view shows everyone's totals.
  await page.goto('./?demo#/costs?only=provider:nowhere');
  await expect(page.locator('.card', { has: page.locator('.card-head h2', { hasText: 'This plan year, everyone' }) }).locator('.glance-answer')).toHaveText('$497.86 your share');
  await expect(page.getByRole('link', { name: /Remove this filter/ })).toHaveCount(0);
});

test('a plan year set in Settings applies to the plans whose claims do not give one', async ({ page }) => {
  await page.goto('./?demo#/costs');
  const note = page.locator('.plan-note');
  await expect(note).toContainText('plan year assumed to be the calendar year');
  await note.getByRole('link', { name: 'Set when your plan year starts' }).click();
  await expect(page).toHaveURL(/#\/settings$/);
  await page.getByLabel('Plan year starts').selectOption({ label: 'April 1' });
  await expect(page.locator('.toast')).toContainText('Plan year set to start April 1');
  expect(await page.evaluate(() => localStorage.getItem('own-your-health-app.plan_year_start'))).toBe('04-01');
  await page.goto('./?demo#/costs');
  await expect(page.locator('.plan-note')).toHaveText(
    'Plan years: Example Care Plan, Jul 1, 2026 to Jun 30, 2027; Example Health Plan and Example Pharmacy Benefits, Apr 1, 2026 to Mar 31, 2027. Example Care Plan: plan year from your plan’s claims. Example Health Plan and Example Pharmacy Benefits: plan year as set in Settings; your plans’ records don’t say.',
  );
  // Back to the calendar year.
  await page.goto('./?demo#/settings');
  await page.getByLabel('Plan year starts').selectOption({ label: 'Not set: the calendar year' });
  expect(await page.evaluate(() => localStorage.getItem('own-your-health-app.plan_year_start'))).toBeNull();
});

test('the month chart fills its card at 12px text, and no label crosses its edge, from 320px up', async ({ page }) => {
  // The chart on the page now: it is drawn again when its width changes, and
  // the one drawn before is gone, so each look finds it afresh.
  const measure = () =>
    page.evaluate(() => {
      const svg = document.querySelector<SVGSVGElement>('svg.cost-chart')!;
      const b = svg.getBoundingClientRect();
      // Every text box of the chart within the chart's own box.
      const outside = [...svg.querySelectorAll('text')].filter((t) => {
        const r = t.getBoundingClientRect();
        return r.left < b.left - 0.5 || r.right > b.right + 0.5 || r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5;
      }).map((t) => t.textContent);
      // Drawn at its box's width, so a label is the size the stylesheet gives it, at any width.
      const fits = Math.abs(b.width - svg.parentElement!.getBoundingClientRect().width) < 1;
      const labelPx = Math.round(Number(getComputedStyle(svg.querySelector('text')!).fontSize.replace('px', '')) * (b.width / svg.viewBox.baseVal.width));
      return { outside, fits, labelPx };
    });
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('./?demo#/costs');
    const chart = page.locator('svg.cost-chart');
    await expect(chart).toBeVisible();
    await expect.poll(measure).toEqual({ outside: [], fits: true, labelPx: 12 });
    // Short amounts on the axis, and the year with the first month named.
    await expect(chart.locator('text', { hasText: /^\$\d[\d.]*[kM]?$/ }).first()).toBeVisible();
    await expect(chart.locator('text', { hasText: '’26' })).toHaveCount(1);
  }
});

test('a month column keeps keyboard focus when the chart is redrawn for a new width', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('./?demo#/costs');
  const column = page.locator('svg.cost-chart a.cost-col').last();
  const target = await column.getAttribute('href');
  await column.focus();
  await page.setViewportSize({ width: 390, height: 900 });
  await expect(page.locator('svg.cost-chart')).toHaveAttribute('viewBox', /^0 0 3\d\d 200$/);
  await expect(page.locator(`svg.cost-chart a.cost-col[href="${target}"]`)).toBeFocused();
});
