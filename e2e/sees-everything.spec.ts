import { expect, test, type Page } from '@playwright/test';
import { CLIENT, FakeGoogle, FOLDER_NAME, USER } from './fake-google';
import { privateCase } from '../test/helpers';
import { ROBIN, SAM } from '../test/sample';

// Who is looking (medrec 0.9.21's `viewers` in views.json): a signed-in
// account whose person sees everything has every item on every screen, each
// private one marked, with nothing left off. The folder is the sample with the
// household's marks (scripts/private-fixtures.mjs), which make Sam's Sep 2026
// endoscopy at Example Endoscopy Center private.

let problems: string[] = [];
let google: FakeGoogle;

test.beforeEach(async ({ page, context }) => {
  problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-22T20:00:00Z'));
  google = new FakeGoogle();
  await google.install(context);
  for (const [path, content] of Object.entries(privateCase('marked'))) {
    if (content === null) google.removeAsMac(path);
    else google.writeAsMac(path, content);
  }
});

test.afterEach(() => {
  expect(problems).toEqual([]);
  expect(google.strays).toEqual([]);
});

const PRIVATE = 'Example Endoscopy Center';
const main = (page: Page) => page.locator('main');

/** views.json with whom each person's accounts are, and what each sees. */
function viewers(of: Record<string, { sees: string; email?: string }>): void {
  const views = JSON.parse(google.read('views/views.json')!) as Record<string, unknown>;
  views.viewers = Object.fromEntries(Object.entries(of).map(([pid, v]) => [pid, { sees: v.sees, accounts: v.email ? [{ provider: 'google', email: v.email }] : [] }]));
  google.writeAsMac('views/views.json', JSON.stringify(views));
}

async function signIn(page: Page): Promise<void> {
  await page.goto(`./?client=${CLIENT}`);
  await page.locator('.row', { hasText: FOLDER_NAME }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('.signin-notice')).toBeVisible();
}

const go = async (page: Page, hash: string) => {
  await page.evaluate((h) => (location.hash = h), hash);
  await expect(main(page).getByRole('heading').first()).toBeVisible();
};

test('an account whose person sees everything has every item on everyone’s screens, each private one marked', async ({ page }) => {
  // Matched whatever the letters' case.
  viewers({ [ROBIN]: { sees: 'everything', email: USER.emailAddress.toUpperCase() }, [SAM]: { sees: 'private-rules' } });
  await signIn(page);
  await go(page, '#/calendar?month=2026-09');
  const visit = main(page).locator('.row', { hasText: PRIVATE }).first();
  await expect(visit).toBeVisible();
  await expect(visit.locator('.chip', { hasText: 'Private' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show private events' })).toHaveCount(0);
  await go(page, '#/papers');
  await expect(main(page).locator('.row', { hasText: `Statement from ${PRIVATE}` }).locator('.chip', { hasText: 'Private' })).toBeVisible();
  await go(page, '#/money/bills');
  await expect(main(page)).toContainText(PRIVATE);
  // Everyone's Costs breaks down by provider again, and lists the claims.
  await go(page, '#/costs');
  await expect(main(page).getByRole('group', { name: 'Break down by' })).toContainText('Provider');
  await expect(main(page)).toContainText(PRIVATE);
  await expect(main(page).getByRole('button', { name: 'Download CSV' })).toBeVisible();
  // Everyone's Money lists the visits.
  await go(page, '#/money');
  await expect(main(page).locator('.card', { has: page.locator('h2', { hasText: 'Biggest costs' }) })).toBeVisible();
  // Search finds them, marked.
  await go(page, `#/search?q=${encodeURIComponent('endoscopy')}`);
  await expect(main(page).locator('.row .chip', { hasText: 'Private' }).first()).toBeVisible();
  // No screen says that private items are left off.
  for (const hash of ['#/', '#/calendar?view=list', '#/money', '#/money/bills', '#/papers', '#/health', '#/costs', '#/updates']) {
    await go(page, hash);
    await expect(main(page).locator('.private-line'), hash).toHaveCount(0);
    await expect(main(page), hash).not.toContainText(/only on their person’s own|never listed here|left off everyone/);
  }
  await go(page, '#/settings');
  await expect(main(page)).toContainText('Shown to you on every screen, each marked Private.');
});

for (const [name, of] of [
  ['a person who sees by the private rules', { [ROBIN]: { sees: 'private-rules', email: USER.emailAddress } }],
  ['nobody', { [SAM]: { sees: 'everything', email: 'someone.else@example.com' } }],
] as const) {
  test(`an account of ${name} has today’s shared screens`, async ({ page }) => {
    viewers(of);
    await signIn(page);
    for (const hash of ['#/calendar?month=2026-09', '#/costs', '#/money/bills']) {
      await go(page, hash);
      await expect(main(page), hash).not.toContainText(PRIVATE);
    }
    await go(page, '#/calendar?month=2026-09');
    await expect(page.getByRole('button', { name: 'Show private events' })).toBeVisible();
  });
}
