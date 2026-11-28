import { expect, test } from '@playwright/test';
import { demoJson, type Overlay } from '../test/helpers';
import { lay } from './lay';
import { SECTIONS } from '../src/ui/router';

// What a family member reads never names medrec's views: views.json is "this
// folder’s summary" on every screen, whether it reads, does not, is in a newer
// layout or is not there. Technical details, closed, keep medrec's terms.

const VIEWS = 'views/views.json';
const STATES: [string, () => Overlay][] = [
  ['as medrec wrote it', () => ({})],
  ['that does not read', () => ({ [VIEWS]: '{' })],
  ['in a newer layout', () => ({ [VIEWS]: JSON.stringify({ ...demoJson<Record<string, unknown>>(VIEWS), schema: 'medrec-views/v3' }) })],
  ['not there, as an older medrec leaves it', () => ({ [VIEWS]: null })],
];
// An imaging study's "XR ankle, 3 views" is its record's own words: a count before it is not medrec's.
const NAMED = /[^.\n]*((?<!\d )\bviews\b|views\.json|medrec[’']s views)[^.\n]*/i;
const PEOPLE = demoJson<{ people: { id: string }[] }>('household.json').people.map((p) => p.id);
/** Every tab, and every person's pages; the links on them lead to the rest. */
const START = ['#/', '#/calendar', '#/money', '#/health', '#/papers', '#/settings', '#/sources', '#/search?q=a', ...PEOPLE.flatMap((id) => SECTIONS.map((s) => `#/p/${id}${s === 'overview' ? '' : `/${s}`}`))];

/** A page's kind: its address without the query, its ids but the person's as one. One page of each kind is read, for each person. */
const kindOf = (hash: string) =>
  hash
    .split('?')[0]!
    .split('/')
    .map((part, i, all) => (all[1] === 'p' && i === 2 ? part : /^[a-z]_[a-z2-7]{20}$/.test(part) || /\d/.test(part) ? ':id' : part))
    .join('/');

for (const [state, overlay] of STATES) {
  test(`no screen names medrec’s views, with views.json ${state}`, async ({ page }) => {
    test.setTimeout(180_000);
    await lay(page, overlay());
    await page.goto('./?demo');
    await expect(page.locator('main')).not.toBeEmpty();
    const seen = new Set<string>();
    const queue = [...START];
    const named: string[] = [];
    while (queue.length) {
      const hash = queue.shift()!;
      if (seen.has(kindOf(hash))) continue;
      seen.add(kindOf(hash));
      await page.evaluate((to) => (location.hash = to), hash);
      await page.waitForTimeout(150);
      // Closed folds are not drawn, so their text is not in what is read here.
      const said = (await page.locator('body').innerText()).match(NAMED);
      if (said) named.push(`${hash}: ${said[0].trim()}`);
      queue.push(...(await page.locator('a[href^="#/"]').evaluateAll((links) => links.map((a) => a.getAttribute('href')!))));
    }
    expect(named).toEqual([]);
    // 89 kinds of page as the sample is now: a crawl that stops early reads too little to say so.
    expect(seen.size).toBeGreaterThanOrEqual(85);
  });
}
