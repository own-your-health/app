import { expect, test, type Page } from '@playwright/test';
import { CLIENT, FakeGoogle, FOLDER_NAME, OTHER_USER, USER } from './fake-google';

// People with access, inviting someone and the invitation's link, against a
// stand-in for Google and Drive (fake-google.ts). The app shares with no one
// and removes no one: Google's own page does, and the stand-in changes who has
// access as that page would. Invented people only.

let problems: string[] = [];
let google: FakeGoogle;

test.beforeEach(async ({ page, context }) => {
  problems = [];
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text());
  });
  page.on('pageerror', (e) => problems.push(String(e)));
  google = new FakeGoogle();
  await google.install(context);
});

test.afterEach(() => {
  expect(problems).toEqual([]);
  expect(google.strays).toEqual([]);
  // Nothing about access is ever written: no request, no permission.
  expect(google.changes).toEqual([]);
});

const NOTICE = 'Example Pediatrics needs a sign-inOn the Mac';
const PAT = { id: '61234567890123456789', type: 'user', role: 'reader', emailAddress: 'pat@example.com', displayName: 'Pat Sample' };

async function signIn(page: Page): Promise<void> {
  await page.goto(`./?client=${CLIENT}`);
  await page.locator('.row', { hasText: FOLDER_NAME }).getByRole('button', { name: 'Open' }).click();
  await expect(page.locator('.signin-notice')).toHaveText(NOTICE);
}

const open = (page: Page, hash: string) => page.evaluate((to) => void (location.hash = to), hash);
const rows = (page: Page) => page.locator('main .row');

test('every page of the invitation fits a 320 px screen', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 780 });
  await signIn(page);
  await open(page, '#/access');
  await expect(rows(page)).toHaveCount(2);
  await page.getByRole('link', { name: 'Invite someone' }).click();
  await page.getByLabel('I have asked every adult whose records are in this folder.').check();
  const wide = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(await wide(), 'before').toBe(0);
  await page.getByRole('link', { name: 'Continue' }).click();
  await expect(page.locator('main h1')).toHaveText('You choose what they can do');
  expect(await wide(), 'role').toBe(0);
  await page.getByRole('radio', { name: /Editor/ }).check();
  await page.getByRole('link', { name: 'Continue as Editor' }).click();
  await expect(page.locator('main h1')).toHaveText('Share the folder in Drive');
  expect(await wide(), 'drive').toBe(0);
});

test('the owner sees who Drive says has access, invites someone in three steps, and gets the link to send', async ({ page, baseURL }) => {
  await signIn(page);
  await open(page, '#/settings');
  await page.getByRole('link', { name: 'People with access' }).click();
  await expect(page.locator('main h1')).toHaveText('People with access');
  await expect(rows(page).locator('.row-title')).toHaveText(['Robin Example', 'Sam Example']);
  await expect(rows(page).first()).toContainText('robin@example.com · this account');
  await expect(rows(page).nth(1)).toContainText('sam@example.com · can see and download everything');
  await expect(page.getByRole('link', { name: 'Open sharing in Drive' })).toHaveAttribute('href', `https://drive.google.com/drive/folders/${google.rootId}`);

  // Step 1: nothing goes on until every adult was asked.
  await page.getByRole('link', { name: 'Invite someone' }).click();
  await expect(page.locator('main h1')).toHaveText('Before you invite someone');
  await expect(page.locator('main')).toContainText('The records, papers, claims and images of Robin, Sam, Alex and Drew');
  await expect(page.locator('main')).toContainText('The adults here are Robin and Sam.');
  const go = page.getByRole('link', { name: 'Continue' });
  await expect(go).toHaveAttribute('aria-disabled', 'true');
  await go.dispatchEvent('click');
  await expect(page.locator('main h1')).toHaveText('Before you invite someone');
  await page.getByLabel('I have asked every adult whose records are in this folder.').check();
  await expect(go).toHaveAttribute('aria-disabled', 'false');
  await go.click();

  // Step 2: the one who shares it chooses; the button says which.
  await expect(page.locator('main h1')).toHaveText('You choose what they can do');
  await expect(page.getByRole('radio', { name: /Viewer/ })).toBeChecked();
  await expect(page.getByRole('link', { name: 'Continue as Viewer' })).toBeVisible();
  await page.getByRole('radio', { name: /Editor/ }).check();
  await page.getByRole('link', { name: 'Continue as Editor' }).click();

  // Step 3: the steps name the role, and only a Viewer's mention downloading.
  await expect(page.locator('main h1')).toHaveText('Share the folder in Drive');
  const steps = page.locator('main ol li');
  await expect(steps.first()).toHaveText('Open the folder as robin@example.com, and choose Share.');
  await expect(steps.nth(2)).toHaveText('Choose Editor.');
  await expect(page.locator('main ol')).not.toContainText('downloading');
  await open(page, '#/access/invite/drive?role=viewer');
  await expect(steps.nth(2)).toHaveText('Choose Viewer.');
  await expect(steps.last()).toContainText('leave downloading on for viewers');

  // Google's page shares it with Pat; the app reads back who is new.
  google.sharedWith.push(PAT);
  await page.getByRole('link', { name: 'I have shared it' }).click();
  await expect(page.locator('main h1')).toHaveText('What Drive says now');
  await expect(rows(page).locator('.row-title')).toHaveText(['Pat Sample']);
  await expect(rows(page).first()).toContainText('New');
  await expect(page.locator('.setup-link')).toHaveText(`${baseURL}#/setup/${encodeURIComponent(CLIENT)}/join/${google.rootId}`);
});

test('removing someone is done on Google’s page, and the app reads back that it was', async ({ page }) => {
  await signIn(page);
  await open(page, '#/access');
  await rows(page).nth(1).getByRole('link', { name: 'How to remove' }).click();
  await expect(page.locator('main h1')).toHaveText('Remove Sam Example');
  await expect(page.locator('main')).toContainText('Drive lists sam@example.com as a Viewer');
  google.sharedWith.splice(1, 1);
  await page.getByRole('button', { name: 'Look again' }).click();
  await expect(page.locator('main')).toContainText('Drive no longer lists them');
});

test('an account that may not share the folder is told whose it is, and sees no one', async ({ page }) => {
  google.viewer = true;
  google.chooses = OTHER_USER;
  await signIn(page);
  await open(page, '#/access');
  await expect(page.locator('main')).toContainText('Google does not show this account who else can open the records folder.');
  await expect(page.locator('main')).toContainText(`The folder belongs to ${USER.displayName} (${USER.emailAddress}).`);
  await expect(page.locator('main')).toContainText('This account can view it and change nothing in it.');
  await expect(rows(page)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Invite someone' })).toHaveCount(0);
});

test('the invited person reads what the link is, signs in, and is told whose records these are', async ({ page }) => {
  google.viewer = true;
  google.chooses = OTHER_USER;
  await page.goto(`./#/setup/${CLIENT}/join/${google.rootId}`);
  await expect(page.locator('main h1')).toHaveText('You are invited to a household’s health records');
  // Nothing went to Google before they chose to.
  expect(google.signIns).toEqual([]);
  await page.getByRole('button', { name: 'Continue to sign in' }).click();
  await expect(page.locator('main h1')).toHaveText('These are the records of Robin, Sam, Alex and Drew');
  await expect(page.locator('main .kv')).toContainText('Shared byRobin Example (robin@example.com)');
  await expect(page.locator('main .kv')).toContainText('You aresam@example.com, a Viewer');
  await page.getByRole('button', { name: 'Open the records' }).click();
  await expect(page.locator('.signin-notice')).toHaveText(NOTICE);
  await expect(page).toHaveURL(/#\/$/);
});

test('an account the folder is not shared with is told so, and can use another', async ({ page }) => {
  google.unshared = true;
  await page.goto(`./#/setup/${CLIENT}/join/${google.rootId}`);
  await page.getByRole('button', { name: 'Continue to sign in' }).click();
  await expect(page.locator('main h2, main h1').first()).toHaveText('This account cannot open that folder');
  await expect(page.locator('main')).toContainText('You signed in as robin@example.com.');
  await expect(page.getByRole('button', { name: 'Use a different account' })).toBeVisible();
  // Drive's 404 for the folder is how it says so.
  problems = problems.filter((p) => !p.includes('status of 404'));
});
