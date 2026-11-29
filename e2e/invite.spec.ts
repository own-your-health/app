import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { CLIENT, FakeGoogle, FOLDER_NAME, OTHER_CLIENT, OTHER_USER, USER } from './fake-google';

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
  // Anywhere on the card chooses it, not only its radio.
  await page.locator('.role-editor li').first().click();
  await expect(page.getByRole('radio', { name: 'Editor', exact: true })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Editor', exact: true })).toHaveAccessibleDescription(/^For someone who keeps the records with you/);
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
  // The choice is in the address, so a redraw keeps it.
  await expect(page).toHaveURL(/#\/access\/invite\/role\?role=editor$/);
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

  // Google's page shares it with Pat; the app reads back everyone, Pat marked new.
  google.sharedWith.push(PAT);
  await page.getByRole('link', { name: 'I have shared it' }).click();
  await expect(page.locator('main h1')).toHaveText('What Drive says now');
  await expect(rows(page).locator('.row-title')).toHaveText(['Robin Example', 'Pat Sample', 'Sam Example']);
  await expect(rows(page).filter({ hasText: 'New' }).locator('.row-title')).toHaveText(['Pat Sample']);
  await expect(page.getByRole('status')).toHaveText('Drive lists one person new.');
  await expect(page.locator('.setup-link')).toHaveText(`${baseURL}#/setup/${encodeURIComponent(CLIENT)}/join/${google.rootId}`);

  // Back to step 1 and on again: what Drive said when it began is kept.
  await open(page, '#/access/invite');
  await expect(page.locator('main h1')).toHaveText('Before you invite someone');
  await open(page, '#/access/invite/done');
  await expect(rows(page).filter({ hasText: 'New' }).locator('.row-title')).toHaveText(['Pat Sample']);

  // General access opened on Google's page is said first.
  google.sharedWith.push({ id: 'anyoneWithLink', type: 'anyone', role: 'reader' });
  const look = page.getByRole('button', { name: 'Look again' });
  await look.focus();
  await look.press('Enter');
  await expect(page.locator('main')).toContainText('Anyone with the link can view this folder.');
  await expect(page.getByRole('status')).toHaveText('Anyone with the link can open this folder. Drive lists one person new.');
  await expect(look).toBeFocused();
});

test('a reload after sharing, partway through, says it cannot tell who is new', async ({ page }) => {
  await signIn(page);
  await open(page, '#/access');
  await page.getByRole('link', { name: 'Invite someone' }).click();
  await page.getByLabel('I have asked every adult whose records are in this folder.').check();
  await page.getByRole('link', { name: 'Continue' }).click();
  await page.getByRole('link', { name: 'Continue as Viewer' }).click();
  await expect(page.locator('main h1')).toHaveText('Share the folder in Drive');
  // Shared on Google's page, then the page reloads before "I have shared it".
  google.sharedWith.push(PAT);
  await page.reload();
  await expect(page.locator('main h1')).toHaveText('Before you invite someone');
  await expect(page.locator('main')).not.toContainText('Nothing has been shared');
  // A second reload, now on step 1's own address, still takes no start.
  await page.reload();
  await expect(page.locator('main h1')).toHaveText('Before you invite someone');
  await expect(page.locator('main')).not.toContainText('Nothing has been shared');
  await page.getByLabel('I have asked every adult whose records are in this folder.').check();
  await page.getByRole('link', { name: 'Continue' }).click();
  await page.getByRole('link', { name: 'Continue as Viewer' }).click();
  await page.getByRole('link', { name: 'I have shared it' }).click();
  await expect(page.locator('main')).toContainText('The app cannot tell who is new');
  await expect(rows(page).locator('.row-title')).toHaveText(['Robin Example', 'Pat Sample', 'Sam Example']);
});

test('a reload on step 2 shows step 1 at its own address, so Continue goes on', async ({ page }) => {
  await signIn(page);
  await open(page, '#/access');
  await page.getByRole('link', { name: 'Invite someone' }).click();
  await page.getByLabel('I have asked every adult whose records are in this folder.').check();
  await page.getByRole('link', { name: 'Continue' }).click();
  await expect(page.locator('main h1')).toHaveText('You choose what they can do');
  await page.reload();
  await expect(page.locator('main h1')).toHaveText('Before you invite someone');
  await expect(page).toHaveURL(/#\/access\/invite$/);
  await page.getByLabel('I have asked every adult whose records are in this folder.').check();
  await page.getByRole('link', { name: 'Continue' }).click();
  await expect(page.locator('main h1')).toHaveText('You choose what they can do');
});

test('a new invitation starts afresh, and one whose start is lost calls no one new', async ({ page }) => {
  await signIn(page);
  // Straight to the end, as after a reload: everyone is listed, no one marked.
  await open(page, '#/access/invite/done');
  await expect(rows(page).locator('.row-title')).toHaveText(['Robin Example', 'Sam Example']);
  await expect(page.locator('main')).toContainText('The app cannot tell who is new');
  await expect(page.locator('main')).not.toContainText('remove it in Drive now');
  await expect(rows(page).filter({ hasText: 'New' })).toHaveCount(0);
});

test('removing someone is done on Google’s page, and the app reads back that it was', async ({ page }) => {
  await signIn(page);
  await open(page, '#/access');
  await rows(page).nth(1).getByRole('link', { name: 'How to remove' }).click();
  await expect(page.locator('main h1')).toHaveText('Remove Sam Example');
  await expect(page.locator('main')).toContainText('Drive lists sam@example.com as a Viewer');
  google.sharedWith.splice(1, 1);
  await page.getByRole('button', { name: 'Look again' }).click();
  await expect(page.locator('main')).toContainText('Drive no longer lists sam@example.com');
  await expect(page.locator('main')).toContainText('Drive lists no group and no general access that would let them in.');
});

test('How to remove names the person from its own read, and says what Drive does not show', async ({ page }) => {
  await signIn(page);
  const sam = google.sharedWith[1]!.id;
  await open(page, `#/access/remove/${sam}`);
  await expect(page.locator('main h1')).toHaveText('Remove Sam Example');
  await expect(page.locator('main ol li').nth(1)).toHaveText('Beside sam@example.com, open the menu and choose Remove access.');
  // Still open to anyone with the link: not "can open nothing".
  google.sharedWith.splice(1, 1, { id: 'anyoneWithLink', type: 'anyone', role: 'reader' });
  await page.getByRole('button', { name: 'Look again' }).click();
  await expect(page.locator('main')).toContainText('The folder is also open beyond the people Drive lists');
  await expect(page.locator('main')).toContainText('Anyone with the link can view this folder.');
  // An id Drive never listed.
  await open(page, '#/access/remove/0000000000000000000');
  await expect(page.locator('main')).toContainText('Drive lists no one by the id in this page’s address');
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

test('an invitation opened on the folder chooser, signed in, is followed from there', async ({ page }) => {
  await page.goto(`./?client=${CLIENT}`);
  await expect(page.locator('.row', { hasText: FOLDER_NAME })).toBeVisible();
  await open(page, `#/join/${google.rootId}`);
  await expect(page.locator('main h1')).toHaveText('These are the records of Robin, Sam, Alex and Drew');
});

test('an invitation to another folder asks before taking the place of the one this device has', async ({ page }) => {
  await signIn(page);
  const other = google.addFolder('Someone Else’s Records');
  await open(page, `#/join/${other}`);
  await expect(page.locator('main h2')).toHaveText('Open another records folder?');
  await page.getByRole('button', { name: `Keep “${FOLDER_NAME}”` }).click();
  await expect(page.locator('.signin-notice')).toHaveText(NOTICE);
  await expect(page).toHaveURL(/#\/$/);

  // Taking it, when it cannot be opened, keeps this device's folder.
  await open(page, `#/join/${other}`);
  await page.getByRole('button', { name: 'Open “Someone Else’s Records”' }).click();
  await expect(page.locator('main h2')).toHaveText('That folder could not be opened');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('own-your-health-app.folder') ?? 'null'))).toEqual({ id: google.rootId, name: FOLDER_NAME });
  await page.getByRole('button', { name: `Open “${FOLDER_NAME}”` }).click();
  await expect(page.locator('.signin-notice')).toHaveText(NOTICE);
});

test('an invited folder that needs a newer app leaves this device its own', async ({ page }) => {
  await signIn(page);
  const household = JSON.parse(readFileSync(new URL('../public/demo/household.json', import.meta.url), 'utf8')) as { schema: string };
  const newer = google.addFolder('Newer Records', { 'household.json': JSON.stringify({ schema: household.schema, format: 999, people: [] }) });
  await open(page, `#/join/${newer}`);
  await page.getByRole('button', { name: 'Open “Newer Records”' }).click();
  await expect(page.getByRole('heading', { name: 'Update the app' })).toBeVisible();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('own-your-health-app.folder') ?? 'null'))).toEqual({ id: google.rootId, name: FOLDER_NAME });
  await page.getByRole('button', { name: `Open “${FOLDER_NAME}”` }).click();
  await expect(page.locator('.signin-notice')).toHaveText(NOTICE);
  await expect(page).toHaveURL(/#\/$/);
});

test('a cut-short invitation opened on the folder chooser goes back to it', async ({ page }) => {
  await page.goto(`./?client=${CLIENT}`);
  await expect(page.locator('.row', { hasText: FOLDER_NAME })).toBeVisible();
  await open(page, '#/join/1AbC');
  await expect(page.locator('main h2')).toHaveText('This invitation link is cut short');
  await page.getByRole('button', { name: 'Go on without it' }).click();
  await expect(page.locator('.row', { hasText: FOLDER_NAME })).toBeVisible();
  expect(google.signIns).toHaveLength(1);
});

test('an invitation naming another client still explains itself, and one cut short says so', async ({ page }) => {
  await page.goto('./');
  await page.evaluate((c) => localStorage.setItem('own-your-health-app.client_id', c), OTHER_CLIENT);
  await page.goto(`./#/setup/${CLIENT}/join/${google.rootId}`);
  await page.getByRole('button', { name: 'Use the link’s client' }).click();
  await expect(page.locator('main h1')).toHaveText('You are invited to a household’s health records');
  expect(google.signIns).toEqual([]);

  await page.goto(`./#/setup/${CLIENT}/join/1AbC`);
  await expect(page.locator('main h2')).toHaveText('This invitation link is cut short');
  expect(google.signIns).toEqual([]);

  // Cut short and naming another client: said before Google too.
  await page.evaluate((c) => localStorage.setItem('own-your-health-app.client_id', c), OTHER_CLIENT);
  await page.goto(`./#/setup/${CLIENT}/join/`);
  await page.getByRole('button', { name: 'Use the link’s client' }).click();
  await expect(page.locator('main h2')).toHaveText('This invitation link is cut short');
  expect(google.signIns).toEqual([]);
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
