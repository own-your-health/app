// Updates: what changed in everyone's records, newest first, the lines since
// this browser last opened it on top. Each line opens what it names: the one
// item, or a page of its own listing them. Every month medrec lists is one
// tap away.

import { called } from '../model/people';
import { button, card, empty, link, row, type Ctx } from '../ui/components';
import { h } from '../ui/dom';
import { dateText, localDay, monthDayText } from '../ui/format';
import { parseRoute, type Route } from '../ui/router';
import { getUpdatesSeen, setUpdatesSeen } from '../settings';
import { countsAny } from '../model/changes';
import { known } from '../model/private';
import type { PersonIndex } from '../model/types';
import { privateLine, quietClaims } from './shared';
import { lineOf, linesInMonth, noun, updateLines, type UpdateLine } from './updates';

type UpdatesRoute = Extract<Route, { name: 'updates' }>;

const SHOWN = 8;

/** What this browser last saw on Updates (the newest entry shown), as it was when this page load first opened it. */
let sinceAtOpen: string | null | undefined;

/** The newest entry Updates last showed, before this page load opened it. */
export function updatesSince(): string | null {
  return sinceAtOpen === undefined ? getUpdatesSeen() : sinceAtOpen;
}

export function linesOf(ctx: Ctx): UpdateLine[] {
  // A claim of a private visit is no more named here than on any other shared screen; one day for both, as other screens use.
  const today = localDay(ctx.now());
  const quiet = quietClaims(ctx.store, today);
  return updateLines(ctx.store.household, (id) => ctx.store.index(id), ctx.store.household.sources, undefined, (id) => quiet.has(id), today);
}

const names = (who: string[]) => (who.length > 1 ? `${who.slice(0, -1).join(', ')} and ${who.at(-1)}` : who[0]!);
const back = () => h('p', null, link({ name: 'updates' }, 'Updates'));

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

/**
 * A month for everyone who lists it: being read, or read with whose could
 * not be and why. One not asked for yet is, and the page drawn again when it
 * is read, if it still shows that month.
 */
function monthRead(ctx: Ctx, month: string): { kind: 'reading' } | { kind: 'read'; failed: { who: string; why: string }[] } {
  const listing = ctx.store.household.people.flatMap((p) => {
    const idx = ctx.store.index(p.id);
    return idx?.changeMonths?.some((m) => m.month === month) && !idx.changesRead?.has(month) ? [{ p, idx }] : [];
  });
  const failed = listing.flatMap(({ p, idx }) => (idx.changeMonthsUnread?.has(month) ? [{ who: called(p), why: idx.changeMonthsUnread.get(month)! }] : []));
  if (failed.length === listing.length) return { kind: 'read', failed };
  void ctx.store.changeMonth(month).then(() => {
    const r = parseRoute(location.hash);
    if (r.name === 'updates' && r.month === month) ctx.render();
  });
  return { kind: 'reading' };
}

/**
 * Whose month could not be read, and why, with Read again: the app's own,
 * which reads the folder afresh and says what came of it. It draws the page
 * only where the folder changed, and a month read when opened is not part of
 * that, so the page is drawn again here if it still shows the month.
 */
function monthFailed(ctx: Ctx, month: string, failed: { who: string; why: string }[]): HTMLElement {
  const again = button('Read again', () => {
    again.disabled = true;
    again.textContent = 'Reading…';
    void ctx.readAgain().finally(() => {
      again.disabled = false;
      again.textContent = 'Read again';
      const r = parseRoute(location.hash);
      if (r.name === 'updates' && r.month === month) ctx.render();
    });
  });
  return card({}, h('p', { role: 'status' }, `${monthName(month)}: ${failed.map((f) => `${f.who}’s changes couldn’t be read (${f.why})`).join('; ')}.`), again);
}

/** Whether everything medrec lists of everyone is read and shown here, so what Updates shows can be marked seen. */
function allShown(ctx: Ctx): boolean {
  return ctx.store.household.people.every((p) => {
    const idx = ctx.store.index(p.id);
    return !idx?.changesUnread && !idx?.changesUnreadable && !(idx?.changeMonths && !known(idx)) && !idx?.changeMonthsUnread?.size;
  });
}

export function updatesView(ctx: Ctx, route: UpdatesRoute): HTMLElement {
  if (route.person && route.entry) {
    const l = lineOf(linesOf(ctx), route.person, route.entry);
    const idx = ctx.store.index(route.person);
    if (l && idx) return linePage(ctx, l, idx);
    // A line of a month not read yet: its link names the month.
    const state = route.month ? monthRead(ctx, route.month) : undefined;
    if (state?.kind === 'reading') return h('div', { class: 'stack' }, back(), card({}, h('p', { class: 'muted', role: 'status' }, `Reading ${monthName(route.month!)}’s changes…`)));
    return h('div', { class: 'stack' }, back(), state?.failed.length ? monthFailed(ctx, route.month!, state.failed) : card({}, empty('This update is not in the records now.')));
  }
  const lines = linesOf(ctx);
  const people = ctx.store.household.people.map((p) => ({ p, idx: ctx.store.index(p.id) }));
  if (sinceAtOpen === undefined) sinceAtOpen = getUpdatesSeen();
  const since = sinceAtOpen;
  // A month is linked where medrec counts something open in it, for someone whose lines can be shown: a month of private changes alone,
  // or of someone held back, would say that something private changed then.
  const months = [...new Set(people.flatMap(({ idx }) => (idx && !idx.changesUnreadable && known(idx) ? (idx.changeMonths ?? []) : []).filter((m) => countsAny(m.open)).map((m) => m.month)))].sort().reverse();
  const head = h('h1', null, 'Updates');
  const notes = [unreadNote(ctx), unreadableNote(ctx), heldNote(ctx)];
  if (!people.some(({ idx }) => idx?.changeMonths || idx?.changesUnread))
    return h('div', { class: 'stack' }, head, card({}, empty('medrec 0.9.19 and later say what each load added, changed and removed. These records were written by an older medrec.')));
  const monthLinks = months.length ? h('p', { class: 'card-all' }, 'By month: ', ...months.flatMap((m, i) => [i ? ' · ' : '', link({ name: 'updates', month: m }, monthName(m))])) : null;
  if (route.month) {
    const month = route.month;
    const state = monthRead(ctx, month);
    if (state.kind === 'reading') return h('div', { class: 'stack' }, back(), h('h1', null, monthName(month)), card({}, h('p', { class: 'muted', role: 'status' }, `Reading ${monthName(month)}’s changes…`)));
    // By the month of medrec's file, which goes by UTC: a line's local day can fall in the month before.
    const of = linesInMonth(lines, month);
    return h(
      'div',
      { class: 'stack' },
      back(),
      h('h1', null, monthName(month)),
      state.failed.length ? monthFailed(ctx, month, state.failed) : null,
      card(
        {},
        h('p', { class: 'sr-only', role: 'status' }, `${of.length} ${of.length === 1 ? 'line' : 'lines'} in ${monthName(month)}`),
        of.length ? of.map(lineRow) : empty(state.failed.length ? 'Nothing is listed from the histories that were read.' : 'Nothing is listed for this month.'),
        monthLinks,
      ),
      ...notes,
      privateLine('Private items show only on their person’s own pages.'),
    );
  }
  // What was shown, not when: the newest line here, and only once everything of everyone is read and shown, so what arrives later is still new.
  const newest = lines.reduce<string | undefined>((a, l) => (!a || l.at > a ? l.at : a), undefined);
  const stored = getUpdatesSeen();
  if (newest && allShown(ctx) && (!stored || newest > stored)) setUpdatesSeen(newest);
  const fresh = since ? lines.filter((l) => l.entries.some((e) => e.at > since)) : [];
  const rest = lines.filter((l) => !fresh.includes(l));
  return h(
    'div',
    { class: 'stack' },
    head,
    since ? card({ title: 'Since your last visit' }, fresh.length ? fresh.map(lineRow) : empty('Nothing new since your last visit.')) : null,
    card({ title: since ? 'Earlier' : 'Recently' }, rest.length ? rest.slice(0, SHOWN).map(lineRow) : empty('Nothing earlier.'), monthLinks),
    ...notes,
    privateLine('Private items show only on their person’s own pages.'),
  );
}

/** Whose history is not read here, and why: behind, still arriving, or not readable. */
function unreadNote(ctx: Ctx): HTMLElement | null {
  const why = ctx.store.household.people.flatMap((p) => {
    const idx = ctx.store.index(p.id);
    if (idx?.changesUnread) return [`${called(p)}’s: ${idx.changesUnread}`];
    return [...(idx?.changeMonthsUnread ?? [])].map(([m, w]) => `${called(p)}’s for ${monthName(m)}: ${w}`);
  });
  return why.length ? h('p', { class: 'small muted' }, `Some updates aren’t listed yet. ${why.join('. ')}.`) : null;
}

/** Whose history medrec could not read on the Mac: left off Updates, a screen everyone sees, since what is private in it may be out of date. */
function unreadableNote(ctx: Ctx): HTMLElement | null {
  const who = ctx.store.household.people.filter((p) => ctx.store.index(p.id)?.changesUnreadable).map((p) => called(p));
  return who.length ? h('p', { class: 'small muted' }, `${names(who)}’s history can’t be read on the Mac, so their updates are left off here until it reads again.`) : null;
}

/** Whose items are all held back: none of their updates is shown here. */
function heldNote(ctx: Ctx): HTMLElement | null {
  const who = ctx.store.household.people.filter((p) => {
    const idx = ctx.store.index(p.id);
    return idx?.changeMonths && !known(idx);
  });
  return who.length ? h('p', { class: 'small muted' }, `${names(who.map((p) => called(p)))}’s updates are left off here while it isn’t known which of their items are private. Their own pages show their records.`) : null;
}

/** Home's line: how many lines are new since Updates was last opened. */
export function updatesLink(ctx: Ctx): HTMLElement | null {
  // As Updates itself: a history late or unreadable for everyone still has a page that says why.
  if (!ctx.store.household.people.some((p) => ctx.store.index(p.id)?.changeMonths || ctx.store.index(p.id)?.changesUnread)) return null;
  const since = updatesSince();
  const n = since ? linesOf(ctx).filter((l) => l.entries.some((e) => e.at > since)).length : 0;
  const unread = ctx.store.household.people.some((p) => ctx.store.index(p.id)?.changesUnread || ctx.store.index(p.id)?.changeMonthsUnread?.size);
  const aside = n ? h('span', { class: 'num' }, `${n} since your last visit`) : unread ? h('span', { class: 'small muted' }, 'Some not listed yet') : since ? h('span', { class: 'small muted' }, 'Nothing new') : null;
  return row({ route: { name: 'updates' }, title: 'Updates', aside, class: 'home-updates' });
}
