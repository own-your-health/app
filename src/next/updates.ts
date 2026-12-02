// Updates: what changed in the household's records, as medrec says pass by
// pass (src/model/changes.ts), one line per day, source and person in plain
// words: "3 new results for Robin, 1 visit changed; a bill settled".
//
// Updates is a screen everyone sees. A line counts what is not private (the
// entry's `open`, less what private.json marks now), names no private item,
// and is left out when nothing of it is left; a person whose items are all
// held back is left out whole. The person's own pages say the rest.
import { called } from '../model/people';
import { seesEverything } from '../model/viewer';
import { countsAny, type ChangeCounts, type ChangeEntry, type DerivedWhat, type KindCounts } from '../model/changes';
import { known, paperPrivate, recordPrivate, sourcePrivate } from '../model/private';
import { eventPrivate, type CareEvent } from './event';
import { personEvents } from './load';
import { sourceName } from '../model/sources';
import type { Household, PersonIndex, Source } from '../model/types';
import type { Route } from '../ui/router';

export interface UpdateLine {
  /** The newest entry's time, and the local day the line is under. */
  at: string;
  day: string;
  person: { id: string; name: string };
  /** "MyChart", "medrec 0.9.17". */
  source: string;
  text: string;
  /** What it opens: the one item it names, else the line's own page. */
  route: Route;
  entries: ChangeEntry[];
}

const NOUNS: Record<string, [string, string]> = {
  result: ['result', 'results'],
  encounter: ['visit', 'visits'],
  medication: ['medicine', 'medicines'],
  immunization: ['vaccine', 'vaccines'],
  claim: ['claim', 'claims'],
  condition: ['diagnosis', 'diagnoses'],
  allergy: ['allergy', 'allergies'],
  coverage: ['plan', 'plans'],
  payment: ['payment', 'payments'],
  invoice: ['bill', 'bills'],
  bill: ['bill', 'bills'],
  message: ['message', 'messages'],
  document: ['paper', 'papers'],
  event: ['visit', 'visits'],
};

export const noun = (kind: string, n: number): string => {
  const [one, many] = NOUNS[kind] ?? ['record', 'records'];
  return `${n} ${n === 1 ? one : many}`;
};

const DERIVED: Record<DerivedWhat, (n: string, many: boolean) => string> = {
  // A settled bill is a statement (a `document`) or a source's own bill (a `bill` record): either way a bill.
  bill_settled: (n, many) => (many ? `${n.replace(/ \w+$/, ' bills')} settled` : 'a bill settled'),
  no_longer_current: (n) => `${n} no longer listed as current`,
  now_current: (n) => `${n} now listed as current`,
  result_flagged: (n, many) => (many ? `${n} flagged out of range` : 'a result flagged out of range'),
  new_share_owed: (n, many) => (many ? `${n} with a new share owed` : 'a new share owed'),
};
/** What medrec works out of one kind only, so a count of unknown kind is still that kind. */
const ONE_KIND = new Set<DerivedWhat>(['bill_settled', 'result_flagged', 'new_share_owed']);
const DERIVED_KIND: Record<DerivedWhat, string> = { bill_settled: 'invoice', no_longer_current: 'condition', now_current: 'condition', result_flagged: 'result', new_share_owed: 'event' };

function sum(into: KindCounts, from: KindCounts): void {
  for (const [k, n] of Object.entries(from)) into[k] = (into[k] ?? 0) + n;
}

/** Several entries' counts as one. */
function merged(cs: ChangeCounts[]): ChangeCounts {
  const out: ChangeCounts = { added: {}, changed: {}, removed: {}, derived: {} };
  for (const c of cs) {
    sum(out.added, c.added);
    sum(out.changed, c.changed);
    sum(out.removed, c.removed);
    for (const [w, k] of Object.entries(c.derived)) sum((out.derived[w as DerivedWhat] ??= {}), k);
  }
  return out;
}

const total = (k: KindCounts) => Object.values(k).reduce((a, b) => a + b, 0);
const byCount = (k: KindCounts) => Object.entries(k).sort((a, b) => b[1] - a[1]);

/**
 * Whether Updates shows anything of a person's history. Not of one the Mac
 * can't read: medrec lists none of it, and Updates leaves the person out and
 * says why. Nor of one whose items are all held back: without a current
 * private list, nothing of theirs is shown.
 */
export const historyShown = (idx: PersonIndex | undefined): idx is PersonIndex => !!idx && !idx.changesUnreadable && (seesEverything() || !!known(idx));

/** The months a person's history lists something in that is not private, by medrec's `open`: none of one Updates does not show. */
export const openMonths = (idx: PersonIndex | undefined): string[] => (historyShown(idx) ? (idx.changeMonths ?? []).filter((m) => seesEverything() || countsAny(m.open)).map((m) => m.month) : []);

/** "3 new results for Robin, 1 visit changed; a bill settled". */
export function countsText(c: ChangeCounts, name?: string): string {
  const phrases = [
    ...byCount(c.added).map(([k, n]) => `${noun(k, n)}`.replace(/^(\d+) /, '$1 new ')),
    ...byCount(c.changed).map(([k, n]) => `${noun(k, n)} changed`),
    ...byCount(c.removed).map(([k, n]) => `${noun(k, n)} removed`),
  ];
  if (phrases.length && name) phrases[0] = `${phrases[0]} for ${name}`;
  const worked = (Object.entries(c.derived) as [DerivedWhat, KindCounts][]).flatMap(([w, k]) => {
    const n = total(k);
    if (!n) return [];
    // One kind names it; several kinds of one noun (a bill as a statement or a record) name that; else "records".
    // A kind not known (a backfilled count, a record no longer here) says "records", but where only one kind can be meant.
    const nouns = new Set(Object.keys(k).map((x) => noun(x, 2)));
    const kind = nouns.size === 1 && !nouns.has(noun('record', 2)) ? Object.keys(k)[0]! : nouns.size === 1 && ONE_KIND.has(w) ? DERIVED_KIND[w] : 'record';
    return [DERIVED[w](noun(kind, n), n > 1)];
  });
  if (!phrases.length && worked.length && name) worked[0] = `${worked[0]} for ${name}`;
  return [phrases.join(', '), worked.join(', ')].filter(Boolean).join('; ');
}

const isEvent = (idx: PersonIndex, id: string) => id.startsWith('e_') || !!idx.events?.events.some((e) => e.id === id);
const isPaper = (idx: PersonIndex, id: string) => idx.documents.some((d) => d.id === id);

/**
 * Whether an id an entry names is private now, judged as other shared
 * screens judge it: a visit as the event (a fill or vaccine with its
 * records), one not found as private; a paper; a portal's bill or payment;
 * a claim of a private visit (`quiet`); a record.
 */
function isPrivate(idx: PersonIndex, id: string, quiet: (id: string) => boolean, event: (id: string) => CareEvent | undefined): boolean {
  if (!known(idx)) return true;
  if (isEvent(idx, id)) {
    const e = event(id);
    return !e || !!eventPrivate(e, idx);
  }
  if (isPaper(idx, id)) return !!paperPrivate(idx, id);
  return quiet(id) || !!(sourcePrivate(idx, id) ?? recordPrivate(idx, id));
}

/**
 * Counts no greater than medrec's open ones, kind by kind: what is counted
 * again never brings back what `open` left out. An id of no known kind
 * (`record`) takes only what is left of `open` after the known kinds.
 */
function capped(k: KindCounts, open: KindCounts, dropped: number): KindCounts {
  const out: KindCounts = {};
  for (const [kind, n] of Object.entries(k)) {
    if (kind === 'record' && open.record === undefined) continue;
    if (Math.min(n, open[kind] ?? 0) > 0) out[kind] = Math.min(n, open[kind]!);
  }
  // Those dropped as private now held some of open's count: they don't free it for another.
  const left = total(open) - total(out) - dropped;
  if (k.record && open.record === undefined && left > 0) out.record = Math.min(k.record, left);
  return out;
}

/** The kind an id is counted under, for counting it again. */
const kindOf = (idx: PersonIndex, id: string): string => (isEvent(idx, id) ? 'event' : isPaper(idx, id) ? 'document' : (idx.records.find((r) => r.id === id)?.kind ?? 'record'));

const any = (c: ChangeCounts) => total(c.added) + total(c.changed) + total(c.removed) + Object.values(c.derived).reduce((a, k) => a + total(k), 0);

/** An entry whole, for someone who sees everything: every line, counted by medrec's `counts`, private ones too. Undefined when it counts nothing. */
export const wholeEntry = (e: ChangeEntry): ChangeEntry | undefined => (any(e.counts) ? { ...e, open: e.counts, openDerived: e.derived } : undefined);

/**
 * An entry as a shared screen shows it: medrec's open lines and counts, less
 * what private.json marks now (a mark made since), counted again from what
 * is left; undefined when nothing is.
 */
export function openEntry(idx: PersonIndex, e: ChangeEntry, quiet: (id: string) => boolean = () => false, event: (id: string) => CareEvent | undefined = () => undefined): ChangeEntry | undefined {
  const keep = (id: string) => !isPrivate(idx, id, quiet, event);
  const added = e.added.filter(keep);
  const changed = e.changed.filter((c) => keep(c.id));
  const removed = e.removed.filter((r) => keep(r.id));
  const derived = e.openDerived.filter((d) => keep(d.id));
  const dropped = added.length < e.added.length || changed.length < e.changed.length || removed.length < e.removed.length || derived.length < e.openDerived.length;
  let counts = e.open;
  if (dropped) {
    const by = (ids: string[]): KindCounts => {
      const k: KindCounts = {};
      for (const id of ids) k[kindOf(idx, id)] = (k[kindOf(idx, id)] ?? 0) + 1;
      return k;
    };
    const worked: ChangeCounts['derived'] = {};
    for (const d of derived) {
      const k = (worked[d.what] ??= {});
      k[kindOf(idx, d.id)] = (k[kindOf(idx, d.id)] ?? 0) + 1;
    }
    for (const w of Object.keys(worked) as DerivedWhat[]) worked[w] = capped(worked[w]!, e.open.derived[w] ?? {}, e.openDerived.filter((d) => d.what === w).length - derived.filter((d) => d.what === w).length);
    // A removed record is no longer in the index: open's own count, less those private now, taken from its largest kinds.
    const gone: KindCounts = { ...e.open.removed };
    for (let n = e.removed.length - removed.length; n > 0; n--) {
      const top = byCount(gone)[0];
      if (!top) break;
      if (top[1] > 1) gone[top[0]] = top[1] - 1;
      else delete gone[top[0]];
    }
    counts = { added: capped(by(added), e.open.added, e.added.length - added.length), changed: capped(by(changed.map((c) => c.id)), e.open.changed, e.changed.length - changed.length), removed: gone, derived: worked };
  }
  if (!any(counts)) return undefined;
  // A line's page lists only what is here to open; an id no longer here counts at most within open's count, never as a row.
  const here = (id: string) => isEvent(idx, id) || isPaper(idx, id) || idx.records.some((r) => r.id === id);
  // A removed record can't be matched to open's counts, so its page lists no more removals than they say.
  return { ...e, added: added.filter(here), changed: changed.filter((c) => here(c.id)), removed: removed.slice(0, total(counts.removed)), derived: derived.filter((d) => here(d.id)), counts, open: counts, openDerived: derived };
}

function sourceOf(e: ChangeEntry, person: string, sources: readonly Source[]): string {
  switch (e.by.kind) {
    case 'import': {
      // Two sources can share a CLI: the entry names its source. One pass of several imports names one only where they all share it.
      if (!e.by.source && !e.by.cli) return 'Several sources';
      const s = sources.find((x) => x.id === e.by.source) ?? sources.find((x) => x.cli === e.by.cli && x.person === person);
      return s ? sourceName(s) : (e.by.cli ?? 'A source');
    }
    case 'upgrade':
      return e.medrec ? `Records updated to medrec ${e.medrec}` : 'Records updated to a new medrec';
    case 'reindex':
      return 'medrec read the records again';
    case 'mark':
      return 'Marked on the Mac';
    case 'intake':
      return 'Papers filed on the Mac';
    case 'edit':
      return 'Changed on the Mac';
  }
}

/** The month of medrec's history file an entry is in. */
export const monthOf = (e: ChangeEntry): string => e.at.slice(0, 7);

/** The lines of one month of medrec's history, by its file's month (UTC), whatever local day they fall on. */
export const linesInMonth = (lines: readonly UpdateLine[], month: string): UpdateLine[] => lines.filter((l) => l.entries.some((e) => monthOf(e) === month));

/** The local day of a time, as the screen groups it. */
const dayOf = (at: string, zone?: string) => new Date(at).toLocaleDateString('en-CA', zone ? { timeZone: zone } : {});

/** Every person's lines, newest first, as a shared screen shows them. */
export function updateLines(household: Household, index: (id: string) => PersonIndex | undefined, sources: readonly Source[], zone?: string, quiet: (id: string) => boolean = () => false, today?: string): UpdateLine[] {
  const groups = new Map<string, UpdateLine>();
  for (const p of household.people) {
    const idx = index(p.id);
    if (!historyShown(idx)) continue;
    // The person's events as their pages make them, read once and only where a line names one.
    let events: Map<string, CareEvent> | undefined;
    const event = (id: string) => (events ??= new Map(personEvents(idx, household, today ?? dayOf(new Date().toISOString(), zone)).map((x) => [x.id, x]))).get(id);
    for (const raw of idx?.changes ?? []) {
      const e = seesEverything() ? wholeEntry(raw) : openEntry(idx, raw, quiet, event);
      if (!e) continue;
      const day = dayOf(e.at, zone);
      const source = sourceOf(e, p.id, sources);
      const key = `${day} ${p.id} ${source}`;
      const g = groups.get(key);
      if (g) g.entries.push(e);
      else groups.set(key, { at: e.at, day, person: { id: p.id, name: called(p) }, source, text: '', route: { name: 'home' }, entries: [e] });
    }
  }
  const lines = [...groups.values()];
  for (const l of lines) {
    const backfilled = l.entries.find((e) => e.by.backfilled);
    l.text = countsText(merged(l.entries.map((e) => e.counts)), l.person.name) + (backfilled ? ' · backfilled from the sitting’s count' : '');
    const ids = new Set(l.entries.flatMap((e) => [...e.added, ...e.changed.map((c) => c.id), ...e.derived.map((d) => d.id)]));
    const removed = l.entries.some((e) => e.removed.length);
    const counted = l.entries.reduce((n, e) => n + total(e.counts.added) + total(e.counts.changed), 0);
    const only = [...ids][0];
    const idx = index(l.person.id);
    l.route =
      ids.size === 1 && !removed && counted <= 1 && only
        ? idx && isEvent(idx, only)
          ? { name: 'event', person: l.person.id, id: only }
          : { name: 'item', person: l.person.id, id: only }
        : { name: 'updates', person: l.person.id, entry: l.entries[0]!.id, month: monthOf(l.entries[0]!) };
  }
  return lines.sort((a, b) => b.at.localeCompare(a.at));
}

/** The line an entry is in, by the person and the entry id. */
export function lineOf(lines: readonly UpdateLine[], person: string, entry: string): UpdateLine | undefined {
  return lines.find((l) => l.person.id === person && l.entries.some((e) => e.id === entry));
}
