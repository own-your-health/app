import { expect, test, type Page } from '@playwright/test';
import { lay } from './lay';
import { fixture, messagesFiles } from '../test/helpers';

// A portal's messages, as medrec 0.9.14 writes them (scripts/message-fixtures.mjs):
// one about a Sep 3 visit, one that names no visit, and one about an Oct 8
// visit the household marked private. Bea, with no records, makes search everyone's.

const ASH = fixture<{ people: { id: string; name: string }[] }>('messages/household.json').people.find((p) => p.name === 'Ash Example')!.id;
const RECORDS = fixture<{ records: { id: string; kind: string; display: string }[] }>('messages/Ash Example/index.json').records;
const message = (topic: string) => RECORDS.find((r) => r.kind === 'message' && r.display === topic)!.id;
const EVENTS = fixture<{ events: { id: string; start: string }[] }>(`messages/views/${ASH}/events.fd187e6f2ac0.json`).events;
const CHECKUP = EVENTS.find((e) => e.start === '2026-09-03')!.id;
const FOLLOW_UP = EVENTS.find((e) => e.start === '2026-10-08')!.id;

let problems: string[] = [];

test.beforeEach(async ({ page }) => {
  problems = [];
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.clock.setFixedTime(new Date('2026-11-22T20:00:00Z'));
  await lay(page, messagesFiles());
});

test.afterEach(() => {
  expect(problems).toEqual([]);
});

const go = (page: Page, path: string) => page.goto(`./?demo${path}`);
const main = (page: Page) => page.locator('main');
const card = (page: Page, title: string) => main(page).locator('.card', { has: page.locator('.card-head h2', { hasText: title }) });

test('a visit lists the portal’s message about it, which opens as who wrote what to whom', async ({ page }) => {
  await go(page, `#/p/${ASH}/e/${CHECKUP}`);
  const about = card(page, 'A message about it');
  await expect(about.locator('.row')).toHaveCount(1);
  await expect(about.locator('.row')).toContainText('Your visit on Sep 3');
  await expect(about.locator('.row')).toContainText('from Jordan Placeholder, MD · Sep 4, 2026');
  await about.locator('.row a').first().click();
  await expect(main(page).locator('h1')).toHaveText('Your visit on Sep 3');
  await expect(main(page).locator('.event-part')).toContainText('Part of');
  await expect(main(page)).toContainText('To');
  await expect(main(page)).toContainText('Ash Example');
  await expect(card(page, 'What it says').locator('.message-text')).toHaveText(['Thank you for coming in yesterday.', 'Your blood pressure looked fine. See you next year.']);
  await expect(card(page, 'Attachment')).toContainText('Visit summary');
  await expect(card(page, 'Attachment')).toContainText('Only the names of attachments are in these records.');
});

test('the visit record’s own page names its message among what was at the visit', async ({ page }) => {
  const visit = RECORDS.find((r) => r.kind === 'encounter' && r.id === fixture<{ records: { id: string; fields: { visit?: string } }[] }>('messages/Ash Example/index.json').records.find((x) => x.id === message('Your visit on Sep 3'))!.fields.visit)!.id;
  await go(page, `#/p/${ASH}/r/${visit}`);
  await expect(card(page, 'At this visit')).toContainText('Message: Your visit on Sep 3');
  await expect(card(page, 'At this visit')).not.toContainText('Nothing else in these records');
  await expect(card(page, 'At this visit')).toContainText('Documents medrec linked to the visit, messages that name it, and records and documents from');
});

test('a message that names no visit opens on its own, part of none', async ({ page }) => {
  await go(page, `#/p/${ASH}/r/${message('Refill question')}`);
  await expect(main(page).locator('h1')).toHaveText('Refill question');
  await expect(main(page).locator('.event-part')).toHaveCount(0);
  await expect(card(page, 'What it says')).toContainText('Can the clinic send the refill to the usual pharmacy?');
  await expect(card(page, 'Attachment')).toHaveCount(0);
});

test('everyone’s search finds a message by its words, and not one private with its visit', async ({ page }) => {
  await go(page, '#/search?q=blood%20pressure');
  await expect(main(page).getByText('Your visit on Sep 3').first()).toBeVisible();
  await expect(main(page)).toContainText('Messages');
  await go(page, '#/search?q=follow-up%20notes');
  await expect(main(page).getByText(/match/).first()).toBeVisible();
  await expect(main(page).getByText('Follow-up notes')).toHaveCount(0);
});

test('the private visit’s own page still lists its message', async ({ page }) => {
  await go(page, `#/p/${ASH}/e/${FOLLOW_UP}`);
  await expect(card(page, 'A message about it')).toContainText('Follow-up notes');
});

test('a message page does not overflow at 320 px', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await go(page, `#/p/${ASH}/r/${message('Your visit on Sep 3')}`);
  await expect(main(page).locator('h1')).toHaveText('Your visit on Sep 3');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});
