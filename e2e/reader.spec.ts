import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { demoJson, type Overlay } from '../test/helpers';
import { CLIENT, FakeGoogle, FOLDER_NAME } from './fake-google';
import { lay } from './lay';
import { macWrites } from './mac';
import { readFileSync } from 'node:fs';
import { ROBIN } from '../test/sample';

// views.json's `reader` (medrec 0.9.11 and later): the oldest medrec contract a
// reader must follow to read the views, `medrec` standing in where it is
// absent. An app that follows an older one reads nothing of the folder and
// says it must be updated; this one looks for its own update first.

const VIEWS = 'views/views.json';
const NOTE = 'These records were written by a newer medrec. Update the app to see them.';
/** The sample's people by the first names its screens give them. */
const PEOPLE = demoJson<{ people: { name: string }[] }>('household.json').people.map((p) => p.name.split(' ')[0]!);

/** The sample's views.json with these `reader` and `medrec`; one left out is absent. */
function views(fields: { reader?: string; medrec?: string }): string {
  const v = demoJson<Record<string, unknown>>(VIEWS);
  delete v.reader;
  delete v.medrec;
  return JSON.stringify({ ...v, ...fields });
}

const withViews = (fields: { reader?: string; medrec?: string }): Overlay => ({ [VIEWS]: views(fields) });
const main = (page: Page) => page.locator('main');

/** Opens the sample, counting the page's loads. */
async function openSample(page: Page, overlay: Overlay): Promise<{ loads: () => number }> {
  await lay(page, overlay);
  let loads = 0;
  page.on('load', () => (loads += 1));
  await page.goto('./?demo');
  return { loads: () => loads };
}

const FAILED = `${NOTE} The app’s site could not be reached to look for a newer app. Check the connection and look again.`;
const NONE_YET = `${NOTE} There is no newer app yet. Look again later.`;

/** The page says to update, its heading taking focus and read with the text, and shows nothing of the folder: no one's name, no tabs, sheet, toast or sample banner. */
async function refused(page: Page, text = NOTE): Promise<void> {
  const heading = main(page).getByRole('heading', { name: 'Update the app' });
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(text);
  await expect(main(page)).toContainText(text);
  await expect(page.locator('.app-tabs, .banner-sample, .scrim, .toast')).toHaveCount(0);
  const shown = await page.locator('body').innerText();
  expect(PEOPLE.filter((name) => shown.includes(name))).toEqual([]);
}

test.describe('a folder whose views do not name their reader', () => {
  for (const medrec of ['0.9.5', '0.9.11', '0.9.13']) {
    test(`opens, written by medrec ${medrec}`, async ({ page }) => {
      await openSample(page, withViews({ medrec }));
      await expect(main(page)).toContainText('Where everyone stands');
    });
  }
});

test('a folder whose reader is the contract the app follows opens', async ({ page }) => {
  await openSample(page, withViews({ reader: '0.9.13', medrec: '0.9.14' }));
  await expect(main(page)).toContainText('Where everyone stands');
});

test('a folder whose reader is newer, with no newer app on the site, shows nothing of itself on any screen, and says to update', async ({ page, baseURL }) => {
  const asked: string[] = [];
  page.on('request', (r) => void (r.resourceType() === 'fetch' && r.url() === baseURL && asked.push(r.url())));
  const { loads } = await openSample(page, withViews({ reader: '0.9.14', medrec: '0.9.14' }));
  await refused(page);
  expect([asked.length, loads()]).toEqual([1, 1]);
  for (const to of ['#/', `#/p/${ROBIN}`, `#/p/${ROBIN}/results`, '#/search?q=a', '#/calendar']) {
    await page.evaluate((hash) => (location.hash = hash), to);
    await refused(page);
  }
  await main(page).getByRole('button', { name: 'Look for an update' }).click();
  await refused(page, NONE_YET);
  expect([asked.length, loads()]).toEqual([2, 1]);
  await expect(main(page).getByRole('button', { name: 'Choose a folder' })).toHaveCount(0);
});

test('a folder whose reader is newer, where the site cannot be reached, says the look failed', async ({ page, baseURL }) => {
  let site = false;
  await page.route(`${baseURL}`, (route) => (route.request().resourceType() === 'fetch' && !site ? route.abort('internetdisconnected') : route.continue()));
  await openSample(page, withViews({ reader: '0.9.14', medrec: '0.9.14' }));
  await refused(page, FAILED);
  site = true;
  await main(page).getByRole('button', { name: 'Look for an update' }).click();
  await refused(page, NONE_YET);
});

test('a folder whose reader is newer loads the newer app on the site, which opens it', async ({ page, baseURL }) => {
  // The site after a deploy: its page names another build, whose script follows medrec 0.9.14's contract.
  let deployed = false;
  let raised = 0;
  await page.route(`${baseURL}`, async (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue();
    const res = await route.fetch();
    deployed = true;
    await route.fulfill({ response: res, body: (await res.text()).replace(/assets\/index-[\w-]+\.js/, 'assets/index-NEWBUILD.js') });
  });
  await page.route(/\/app\/assets\/index-[\w-]+\.js$/, async (route) => {
    const res = await route.fetch();
    const script = await res.text();
    if (!deployed) return route.fulfill({ response: res, body: script });
    raised = script.split('`0.9.13`').length - 1;
    await route.fulfill({ response: res, body: script.replace('`0.9.13`', '`0.9.14`') });
  });
  const { loads } = await openSample(page, withViews({ reader: '0.9.14', medrec: '0.9.14' }));
  await expect(main(page)).toContainText('Where everyone stands');
  expect([loads(), raised]).toEqual([2, 1]);
  expect(new URL(page.url()).search).toBe('?demo');
});

test('a page that still loads the old app after reloading for a newer one says to update and reloads no more by itself, but the button loads it again', async ({ page, baseURL }) => {
  await page.route(`${baseURL}`, async (route) => {
    if (route.request().resourceType() !== 'fetch') return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/assets\/index-[\w-]+\.js/, 'assets/index-NEWBUILD.js') });
  });
  const { loads } = await openSample(page, withViews({ reader: '0.9.14', medrec: '0.9.14' }));
  await refused(page);
  expect(loads()).toBe(2);
  await main(page).getByRole('button', { name: 'Look for an update' }).click();
  await expect.poll(loads).toBe(3);
  await refused(page);
  expect(loads()).toBe(3);
});

test('the sample, read again after medrec writes views with a newer reader, leaves the screen and its sample banner', async ({ page }) => {
  const overlay: Overlay = {};
  await openSample(page, overlay);
  await expect(main(page)).toContainText('Where everyone stands');
  await expect(page.locator('.banner-sample')).toBeVisible();
  Object.assign(overlay, withViews({ reader: '0.9.14', medrec: '0.9.14' }));
  await main(page).getByRole('button', { name: 'Refresh' }).click();
  // The sample's Mac picks the request up and loads in about 6 seconds.
  await expect(main(page).getByRole('heading', { name: 'Update the app' })).toBeVisible({ timeout: 20_000 });
  await refused(page);
});

test('the site says which medrec contract it follows, to anyone, as JSON', async ({ request }) => {
  const res = await request.get('medrec-contract.json');
  expect([res.status(), res.headers()['content-type']]).toEqual([200, 'application/json']);
  expect(await res.text()).toBe(readFileSync('src/medrec-contract.json', 'utf8'));
  expect(await res.json()).toEqual({ schema: 'own-your-health-app/medrec-contract/v1', follows: '0.9.13' });
});

/** What Read again says when the views still do not read. */
const STILL = 'This folder’s summary still couldn’t be read. What went wrong is under Technical details.';

test('a views.json that does not read opens the folder, says so once with its items held, and reads it again on asking', async ({ page }) => {
  const overlay: Overlay = { [VIEWS]: '{' };
  await openSample(page, overlay);
  await expect(main(page)).toContainText('Where everyone stands');
  const note = page.locator('.banner-views');
  const again = note.getByRole('button', { name: 'Read again' });
  // In words a family member knows; medrec's own term and the error wait under Technical details.
  await expect(note.locator('> span')).toHaveText('This folder’s summary couldn’t be read. Until it can, shared screens show no one’s items, and visits are grouped by this app.');
  await expect(note.locator('> span')).toHaveAttribute('role', 'status');
  await expect(note.locator('details')).toHaveAttribute('aria-live', 'off');
  expect(await note.innerText()).not.toContain('medrec');
  const tech = note.locator('details');
  // Tall enough to tap, as a source's Error details is.
  expect((await tech.locator('summary').boundingBox())!.height).toBeGreaterThanOrEqual(30);
  await tech.getByText('Technical details').click();
  await expect(tech.locator('p')).toHaveText(/^medrec’s views, views\/views\.json, could not be read: \S/);
  await tech.getByText('Technical details').click();
  await expect(page.getByRole('heading', { name: 'Update the app' })).toHaveCount(0);
  // One line, kept as the person moves about, so it is not said again.
  await note.evaluate((el) => el.setAttribute('data-first', ''));
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(main(page)).toContainText('Not listed: everyone’s items are left off shared screens');
  await page.evaluate(() => (location.hash = '#/search'));
  await expect(page.locator('.banner-views[data-first]')).toHaveCount(1);
  // Still not readable: the error is said once, what the person typed stays, and the button keeps focus.
  await page.getByRole('searchbox').fill('vaccine');
  await again.focus();
  await page.keyboard.press('Enter');
  const toast = page.locator('.toast');
  await expect(toast).toHaveText(STILL);
  await expect(page.getByRole('searchbox')).toHaveValue('vaccine');
  await expect(again).toBeFocused();
  await expect(page.locator('.banner-views[data-first]')).toHaveCount(1);
  // Moved on while it read: focus stays where the person put it.
  await again.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('searchbox').focus();
  await expect(toast).toHaveText(STILL);
  await expect(again).toHaveText('Read again');
  await expect(page.getByRole('searchbox')).toBeFocused();
  // medrec's views read: the note goes, and medrec's list of private items is in use.
  delete overlay[VIEWS];
  await again.click();
  await expect(note).toHaveCount(0);
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(main(page)).toContainText('Left off shared screens, as medrec lists them');
});

/** The doctor sheet's status with the reason left to the line across the top. */
const SHEET_HELD = /^Robin’s items are left off this sheet until you include them, private ones too\.$/;

test('with views.json that does not read, each note says only what the line across the top leaves unsaid', async ({ page }) => {
  await openSample(page, { [VIEWS]: '{' });
  await expect(main(page)).toContainText('Where everyone stands');
  await expect(page.locator('.held-note')).toHaveCount(0);
  // Shared screens hold everyone's bills back; a person's own say what theirs go by.
  await page.evaluate((to) => (location.hash = to), `#/money?who=${ROBIN}`);
  await expect(main(page).getByText(/^Without this folder’s summary, which says what is paid, only receipts say which of Robin’s bills are paid\.$/)).toHaveCount(1);
  await page.evaluate((to) => (location.hash = to), `#/p/${ROBIN}/medicines`);
  await expect(main(page)).toContainText('Without this folder’s summary, which says what is current, each record’s own status says it.');
  await page.evaluate((to) => (location.hash = to), `#/p/${ROBIN}/timeline`);
  await main(page).locator('a[href*="/e/"]').first().click();
  await expect(main(page)).toContainText('The app grouped these by medrec’s matching rules.');
  await expect(main(page)).not.toContainText('summary');
  await page.evaluate((to) => (location.hash = to), `#/health/doctor?who=${ROBIN}`);
  await expect(main(page).getByText(SHEET_HELD)).toHaveCount(1);
  // The list notes stay; the reason the line gives is not said again.
  await expect(main(page)).not.toContainText(/couldn’t be read|written by a newer medrec/);
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(main(page)).toContainText('This folder’s summary couldn’t be read, so this app groups the visits itself.');
  await expect(main(page)).not.toContainText(`${demoJson<{ people: { name: string }[] }>('household.json').people[0]!.name}:`);
});

const NEWER_LAYOUT = () => JSON.stringify({ ...demoJson<Record<string, unknown>>(VIEWS), schema: 'medrec-views/v3', reader: '0.9.11' });
const NEWER_SAID = 'This folder’s summary is written by a newer medrec. Update the app to see it.';

test('Read again that finds views in a newer layout the app may still read turns the line to say so, with Update the app', async ({ page }) => {
  const overlay: Overlay = { [VIEWS]: '{' };
  await openSample(page, overlay);
  const note = page.locator('.banner-views');
  await expect(note).toBeVisible();
  overlay[VIEWS] = NEWER_LAYOUT();
  await note.getByRole('button', { name: 'Read again' }).focus();
  await page.keyboard.press('Enter');
  await expect(note.locator('> span')).toHaveText(NEWER_SAID);
  await expect(note.getByRole('button', { name: 'Read again' })).toHaveCount(0);
  await expect(note.getByRole('button', { name: 'Update the app' })).toBeFocused();
  // The line says it; no toast says it again.
  await expect(page.locator('.toast')).toHaveCount(0);
});

test('views in a newer layout the app may still read say so once across the top, and Update the app looks for a newer app', async ({ page, baseURL }) => {
  let deployed = false;
  await page.route(`${baseURL}`, async (route) => {
    if (route.request().resourceType() !== 'fetch' || !deployed) return route.continue();
    const res = await route.fetch();
    await route.fulfill({ response: res, body: (await res.text()).replace(/assets\/index-[\w-]+\.js/, 'assets/index-NEWBUILD.js') });
  });
  const { loads } = await openSample(page, { [VIEWS]: NEWER_LAYOUT() });
  const note = page.locator('.banner-views');
  await expect(note.locator('> span')).toHaveText(NEWER_SAID);
  await expect(note.getByRole('button', { name: 'Read again' })).toHaveCount(0);
  // Shared screens leave the reason to the line; a list says only what it goes by.
  await expect(main(page)).toContainText('Where everyone stands');
  await expect(page.locator('.held-note')).toHaveCount(0);
  await page.evaluate((to) => (location.hash = to), `#/p/${ROBIN}/conditions`);
  await expect(main(page)).toContainText('Without this folder’s summary, which says what is current, each record’s own status says it.');
  await page.evaluate(() => (location.hash = '#/settings'));
  await expect(main(page)).toContainText('This folder’s summary is written by a newer medrec, so this app groups the visits itself.');
  const tech = main(page).locator('details', { hasText: 'Technical details' });
  await tech.getByText('Technical details').click();
  await expect(tech.locator('p')).toHaveText('medrec’s views, views/views.json, are in layout medrec-views/v3; this app reads medrec-views/v2.');
  await page.evaluate((to) => (location.hash = to), `#/health/doctor?who=${ROBIN}`);
  await expect(main(page).getByText(SHEET_HELD)).toHaveCount(1);
  // The list notes stay; the reason the line gives is not said again.
  await expect(main(page)).not.toContainText(/couldn’t be read|written by a newer medrec/);
  // No newer app on the site yet: it says so, the page stays, and the keyboard stays on the button.
  const update = note.getByRole('button', { name: 'Update the app' });
  await update.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.toast')).toHaveText('There is no newer app yet. Look again later.');
  await expect(update).toBeFocused();
  expect(loads()).toBe(1);
  // One there: it loads it.
  deployed = true;
  await update.click();
  await expect.poll(loads).toBe(2);
});

test.describe('signed in to Drive', () => {
  async function signIn(page: Page, context: BrowserContext, overlay: Overlay = {}): Promise<FakeGoogle> {
    const google = new FakeGoogle(new Date('2026-11-22T20:00:00Z'));
    for (const [path, text] of Object.entries(overlay)) if (text !== null) google.writeAsMac(path, text);
    await google.install(context);
    await page.goto(`./?client=${CLIENT}`);
    await page.locator('.row', { hasText: FOLDER_NAME }).getByRole('button', { name: 'Open' }).click();
    return google;
  }

  test('a folder whose reader is newer is not opened: nothing but views.json, household.json and the answered requests is read, and it stays chosen', async ({ page, context }) => {
    const google = await signIn(page, context, withViews({ reader: '0.9.14', medrec: '0.9.14' }));
    await refused(page);
    await page.waitForTimeout(300);
    expect([...new Set(google.reads)].filter((r) => ![VIEWS, 'household.json'].includes(r) && !r.startsWith('_requests/done'))).toEqual([]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('own-your-health-app.folder') ?? 'null') as { name?: string } | null)).toMatchObject({ name: FOLDER_NAME });
    // Another folder is one tap away; choosing forgets this one.
    await main(page).getByRole('button', { name: 'Choose a folder' }).click();
    await expect(page.locator('.row', { hasText: FOLDER_NAME })).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('own-your-health-app.folder'))).toBeNull();
  });

  test('an open folder whose household.json medrec writes again in a newer format leaves the screen, and says to update', async ({ page, context }) => {
    const google = await signIn(page, context);
    await expect(main(page)).toContainText('Where everyone stands');
    const household = { ...demoJson<Record<string, unknown>>('household.json'), format: 99 };
    await macWrites(page, google, { 'household.json': JSON.stringify(household) }, 1);
    const said = main(page).locator('p').first();
    await expect(said).toHaveText(/newer than this app reads\b.* Update the app\.$/);
    await refused(page, await said.innerText());
  });

  test('an open Mark paid sheet closes when the folder is refused on reading it again', async ({ page, context }) => {
    const google = await signIn(page, context);
    await expect(main(page)).toContainText('Where everyone stands');
    await page.evaluate(() => (location.hash = '#/money/bills'));
    await main(page).getByRole('button', { name: /^Mark paid:/ }).first().click();
    await expect(page.getByRole('dialog', { name: 'Mark paid' })).toBeVisible();
    await macWrites(page, google, withViews({ reader: '0.9.14', medrec: '0.9.14' }), 2);
    await refused(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('an open folder whose views medrec writes again with a newer reader leaves the screen, and says to update', async ({ page, context }) => {
    const google = await signIn(page, context);
    await expect(main(page)).toContainText('Where everyone stands');
    await page.evaluate((hash) => (location.hash = hash), `#/p/${ROBIN}/results`);
    await expect(main(page).locator('.row').first()).toBeVisible();
    await macWrites(page, google, withViews({ reader: '0.9.14', medrec: '0.9.14' }), 0);
    await refused(page);
  });
});
