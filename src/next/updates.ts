// Updates: what changed in the household's records, as medrec says pass by
// pass (src/model/changes.ts), one line per day, source and person in plain
// words: "3 new results for Robin, 1 visit changed; a bill settled".
//
// Updates is a screen everyone sees. A line counts what is not private (the
// entry's `open`), names no private item, and is left out when all it names
// is private; the person's own pages say the rest.
import { called } from '../model/people';
import type { ChangeCounts, ChangeEntry, DerivedWhat, KindCounts } from '../model/changes';
import { paperPrivate, recordPrivate } from '../model/private';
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
    const kind = Object.keys(k).length === 1 && Object.keys(k)[0] !== 'record' ? Object.keys(k)[0]! : DERIVED_KIND[w];
    return [DERIVED[w](noun(kind, n), n > 1)];
  });
  if (!phrases.length && worked.length && name) worked[0] = `${worked[0]} for ${name}`;
  return [phrases.join(', '), worked.join(', ')].filter(Boolean).join('; ');
}

/** Whether an id an entry names is private: a record's or a paper's. */
const isPrivate = (idx: PersonIndex, id: string) => !!(recordPrivate(idx, id) ?? (idx.documents.some((d) => d.id === id) ? paperPrivate(idx, id) : undefined));

/** An entry as a shared screen shows it: no private id, or nothing when all it names is private. */
export function openEntry(idx: PersonIndex, e: ChangeEntry): ChangeEntry | undefined {
  const keep = (id: string) => !isPrivate(idx, id);
  // medrec's open lines, and the private.json read now, for a mark made since.
  const out: ChangeEntry = { ...e, added: e.added.filter(keep), changed: e.changed.filter((c) => keep(c.id)), removed: e.removed.filter((r) => keep(r.id)), derived: e.openDerived.filter((d) => keep(d.id)), counts: e.open, open: e.open, openDerived: e.openDerived };
  const c = e.open;
  const any = total(c.added) + total(c.changed) + total(c.removed) + Object.values(c.derived).reduce((a, k) => a + total(k), 0);
  return any ? out : undefined;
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

/** The local day of a time, as the screen groups it. */
const dayOf = (at: string, zone?: string) => new Date(at).toLocaleDateString('en-CA', zone ? { timeZone: zone } : {});

/** Every person's lines, newest first, as a shared screen shows them. */
export function updateLines(household: Household, index: (id: string) => PersonIndex | undefined, sources: readonly Source[], zone?: string): UpdateLine[] {
  const groups = new Map<string, UpdateLine>();
  for (const p of household.people) {
    const idx = index(p.id);
    // A history the Mac can't read: medrec lists none of it, and a shared screen leaves the person out and says why.
    if (idx?.changesUnreadable) continue;
    for (const raw of idx?.changes ?? []) {
      const e = openEntry(idx!, raw);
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
    l.route = ids.size === 1 && !removed && counted <= 1 ? { name: 'item', person: l.person.id, id: [...ids][0]! } : { name: 'updates', person: l.person.id, entry: l.entries[0]!.id };
  }
  return lines.sort((a, b) => b.at.localeCompare(a.at));
}

/** The line an entry is in, by the person and the entry id. */
export function lineOf(lines: readonly UpdateLine[], person: string, entry: string): UpdateLine | undefined {
  return lines.find((l) => l.person.id === person && l.entries.some((e) => e.id === entry));
}
