// Updates: what changed in everyone's records, newest first, the lines since
// this browser last opened it on top. Each line opens what it names: the one
// item, or a page of its own listing them. Older months are one tap away.

import { called } from '../model/people';
import { card, empty, link, row, type Ctx } from '../ui/components';
import { h } from '../ui/dom';
import { dateText, monthDayText } from '../ui/format';
import type { Route } from '../ui/router';
import { getUpdatesSeen, setUpdatesSeen } from '../settings';
import type { PersonIndex } from '../model/types';
import { privateLine } from './shared';
import { lineOf, noun, updateLines, type UpdateLine } from './updates';

type UpdatesRoute = Extract<Route, { name: 'updates' }>;

const SHOWN = 8;

/** When this browser last opened Updates, as it was when this page load first opened it. */
let sinceAtOpen: string | null | undefined;

/** The months this page load asked the store to read. */
const asked = new Set<string>();

/** The time Updates was last opened, before this page load opened it. */
export function updatesSince(): string | null {
  return sinceAtOpen === undefined ? getUpdatesSeen() : sinceAtOpen;
}

export function linesOf(ctx: Ctx): UpdateLine[] {
  return updateLines(ctx.store.household, (id) => ctx.store.index(id), ctx.store.household.sources);
}

/** A changed field's name in words: a record's own fields are `fields.<name>`. */
const FIELD: Record<string, string> = { abatement: 'end date', words: 'wording', interpretation: 'flag', onset: 'start date', days_supply: 'days’ supply' };
export const fieldWord = (f: string): string => {
  const name = f.replace(/^fields\./, '');
  return FIELD[name] ?? name.replaceAll('_', ' ');
};
const CHANGE_WHY: Record<string, string> = { new_version: 'its source sent it otherwise', reread: 'read again', rule: 'read by a new rule', edit: 'edited' };
const REMOVE_WHY: Record<string, string> = { in_error: 'its source says it was entered in error', not_served: 'its source no longer sends it', gone: 'medrec no longer has it' };
/** Why something is no longer current, by medrec's word for it (its `left_current`). */
const LEFT: Record<string, string> = {
  abatement: 'ended, as its source says',
  ended_by_date: 'ended by its date',
  ended: 'ended',
  on_hold: 'on hold',
  draft: 'a draft',
  visit_diagnosis: 'a diagnosis from a visit, not on the problem list',
  in_error: 'entered in error',
  verification_refuted: 'ruled out',
  status_refuted: 'ruled out',
  'status_entered-in-error': 'entered in error',
  status_other: 'its source gave another status',
  current_not_listed: 'no longer among the current, though its source still says current',
  gone: 'no longer in medrec’s list of what is current',
  no_standing: 'medrec made no list of what is current',
};
/** medrec's word for why something is no longer current, in words: `status_<word>` is the source's own status word, "<word> by its source". */
export const whyWord = (w: string): string => LEFT[w] ?? (w.startsWith('status_') ? `${w.slice(7).replaceAll('-', ' ')} by its source` : w.replaceAll('_', ' '));
const FLAG: Record<string, string> = { high: 'high', low: 'low', critical: 'critical', abnormal: 'abnormal' };

const monthName = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function lineRow(l: UpdateLine): HTMLElement {
  return row({ route: l.route, title: l.text, meta: `${monthDayText(l.day)} · ${l.source}` });
}

function linePage(ctx: Ctx, l: UpdateLine, idx: PersonIndex): HTMLElement {
  const name = (id: string) => idx.records.find((r) => r.id === id)?.display ?? idx.documents.find((d) => d.id === id)?.title ?? 'A paper';
  const kindOf = (id: string) => idx.records.find((r) => r.id === id)?.kind ?? (idx.documents.some((d) => d.id === id) ? 'document' : id.startsWith('e_') ? 'event' : 'record');
  const what = (id: string) => noun(kindOf(id), 1).replace(/^1 /, '');
  const event = (id: string) => idx.events?.events.find((e) => e.id === id);
  const item = (id: string, meta: string): HTMLElement =>
    kindOf(id) === 'event' ? row({ route: { name: 'event', person: l.person.id, id }, title: event(id)?.title ?? 'A visit', meta }) : row({ route: { name: 'item', person: l.person.id, id }, title: name(id), meta });
  const added = [...new Set(l.entries.flatMap((e) => e.added))];
  const changed = l.entries.flatMap((e) => e.changed);
  const removed = l.entries.flatMap((e) => e.removed);
  const derived = l.entries.flatMap((e) => e.derived);
  const WORKED: Record<string, string> = { bill_settled: 'Settled', no_longer_current: 'No longer listed as current', now_current: 'Now listed as current', result_flagged: 'Flagged out of range', new_share_owed: 'A new share owed' };
  const backfilled = l.entries.find((e) => e.by.backfilled);
  return h(
    'div',
    { class: 'stack' },
    h('p', null, link({ name: 'updates' }, 'Updates')),
    card(
      {},
      h('h1', null, l.source),
      h('p', { class: 'muted' }, `${dateText(l.day)} · ${l.person.name}`),
      h('p', null, l.text.replace(/ · backfilled.*$/, '')),
      backfilled ? h('p', { class: 'small muted' }, `medrec counted these when it was updated from ${backfilled.by.from ?? 'an older version'}, so they name no records (backfilled from the sitting’s count).`) : null,
    ),
    added.length ? card({ title: 'New' }, added.map((id) => item(id, what(id)))) : null,
    changed.length ? card({ title: 'Changed' }, changed.map((c) => item(c.id, c.fields.length ? `${c.fields.map(fieldWord).join(', ').replace(/, ([^,]*)$/, ' and $1')} changed` : c.why ? (CHANGE_WHY[c.why] ?? 'changed') : 'changed'))) : null,
    removed.length ? card({ title: 'Removed' }, removed.map((r) => row({ title: 'A record removed', meta: (r.why ? REMOVE_WHY[r.why] : undefined) ?? 'medrec no longer has it' }))) : null,
    derived.length ? card({ title: 'Worked out by medrec' }, derived.map((d) => item(d.id, [d.what === 'result_flagged' && d.flag ? `Flagged ${FLAG[d.flag] ?? d.flag}` : WORKED[d.what], d.why ? whyWord(d.why) : null].filter(Boolean).join(' · ')))) : null,
    privateLine('Private items show only on their person’s own pages.'),
  );
}

export function updatesView(ctx: Ctx, route: UpdatesRoute): HTMLElement {
  const lines = linesOf(ctx);
  if (route.person && route.entry) {
    const l = lineOf(lines, route.person, route.entry);
    const idx = ctx.store.index(route.person);
    if (l && idx) return linePage(ctx, l, idx);
    return h('div', { class: 'stack' }, h('p', null, link({ name: 'updates' }, 'Updates')), card({}, empty('This update is not in the records now.')));
  }
  if (sinceAtOpen === undefined) {
    sinceAtOpen = getUpdatesSeen();
    setUpdatesSeen(ctx.now().toISOString().replace(/\.\d+Z$/, 'Z'));
  }
  const since = sinceAtOpen;
  const months = [...new Set(ctx.store.household.people.flatMap((p) => (ctx.store.index(p.id)?.changeMonths ?? []).map((m) => m.month)))].sort().reverse();
  const anyView = ctx.store.household.people.some((p) => ctx.store.index(p.id)?.changeMonths);
  const head = h('h1', null, 'Updates');
  if (!anyView) return h('div', { class: 'stack' }, head, card({}, empty('medrec 0.9.19 and later say what each load added, changed and removed. These records were written by an older medrec.')));
  if (route.month) {
    const month = route.month;
    const unread = ctx.store.household.people.some((p) => {
      const idx = ctx.store.index(p.id);
      return idx?.changeMonths?.some((m) => m.month === month) && !idx.changesRead?.has(month);
    });
    // An older month is read when it is opened, then drawn again.
    if (unread && !asked.has(month)) {
      asked.add(month);
      void ctx.store.changeMonth(month).then(() => ctx.render(), () => ctx.render());
    }
    if (unread) return h('div', { class: 'stack' }, h('p', null, link({ name: 'updates' }, 'Updates')), h('h1', null, monthName(month)), card({}, empty('Reading this month’s changes…')));
    const of = lines.filter((l) => l.day.startsWith(month));
    return h('div', { class: 'stack' }, h('p', null, link({ name: 'updates' }, 'Updates')), h('h1', null, monthName(route.month)), card({}, of.length ? of.map(lineRow) : empty('Nothing changed this month, or it is older than the app reads.')), privateLine('Private items show only on their person’s own pages.'));
  }
  const fresh = since ? lines.filter((l) => l.entries.some((e) => e.at > since)) : [];
  const rest = lines.filter((l) => !fresh.includes(l));
  const older = months.slice(1);
  return h(
    'div',
    { class: 'stack' },
    head,
    since ? card({ title: 'Since your last visit' }, fresh.length ? fresh.map(lineRow) : empty(`Nothing has changed since ${dateText(since.slice(0, 10))}.`)) : null,
    card(
      { title: since ? 'Earlier' : 'Recently' },
      rest.length ? rest.slice(0, SHOWN).map(lineRow) : empty('Nothing earlier.'),
      older.length ? h('p', { class: 'card-all' }, ...older.slice(0, 3).flatMap((m, i) => [i ? ' · ' : '', link({ name: 'updates', month: m }, monthName(m))])) : null,
    ),
    unreadableNote(ctx),
    privateLine('Private items show only on their person’s own pages.'),
  );
}

/** Whose history medrec could not read on the Mac: left off Updates, a screen everyone sees, since what is private in it may be out of date. */
function unreadableNote(ctx: Ctx): HTMLElement | null {
  const who = ctx.store.household.people.filter((p) => ctx.store.index(p.id)?.changesUnreadable).map((p) => called(p));
  if (!who.length) return null;
  const names = who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who[0];
  return h('p', { class: 'small muted' }, `${names}’s history can’t be read on the Mac, so their updates are left off here until it reads again.`);
}

/** Home's line: how many lines are new since Updates was last opened. */
export function updatesLink(ctx: Ctx): HTMLElement | null {
  if (!ctx.store.household.people.some((p) => ctx.store.index(p.id)?.changeMonths)) return null;
  const since = updatesSince();
  const n = since ? linesOf(ctx).filter((l) => l.entries.some((e) => e.at > since)).length : 0;
  return row({ route: { name: 'updates' }, title: 'Updates', aside: since ? (n ? h('span', { class: 'num' }, `${n} since your last visit`) : h('span', { class: 'small muted' }, 'Nothing new')) : null, class: 'home-updates' });
}
