// The history of two people's data updates as medrec 0.9.19 writes it
// (scripts/change-fixtures.mjs): what each import, the papers filed and a
// mark made of their records, and what Updates says of it, a screen
// everyone sees.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { lineOf, linesInMonth, openEntry, updateLines } from '../src/next/updates';
import type { PersonIndex } from '../src/model/types';
import { eventPrivate } from '../src/next/event';
import { personEvents } from '../src/next/load';
import { changeFiles, folderOf, medicineFiles } from './helpers';

const store = new Store(folderOf(changeFiles()));
await store.load();
const of = (name: string) => store.index(store.household.people.find((p) => p.name === name)!.id)!;
const [ash, bea] = [of('Ash Example'), of('Bea Example')];
const lines = (index: (id: string) => PersonIndex | undefined = (id) => store.index(id)) => updateLines(store.household, index, store.household.sources, 'UTC');
const a1c = ash.records.find((r) => r.kind === 'result' && r.date?.startsWith('2026-11-12'))!;

describe('the history medrec 0.9.19 writes', () => {
  it('is read for each person: the month it lists and its entries, newest first', () => {
    expect([ash.changeMonths?.map((m) => m.month), ash.changes?.length, bea.changes?.length, ash.changesRead?.has('2026-11')]).toEqual([['2026-11'], 3, 2, true]);
    expect(ash.changes!.map((e) => e.by.kind)).toEqual(['intake', 'import', 'import']);
  });

  it('names a record’s changed fields as fields.<name>, and says why something is no longer current in medrec’s words', () => {
    const nov13 = ash.changes![1]!;
    expect(nov13.changed.flatMap((c) => c.fields).filter((f) => f.startsWith('fields.')).sort()).toEqual(['fields.abatement', 'fields.interpretation', 'fields.value']);
    expect(nov13.derived.find((d) => d.what === 'no_longer_current')?.why).toBe('status_resolved');
    expect(nov13.derived.filter((d) => d.what === 'result_flagged').map((d) => d.flag)).toEqual(['high', 'high']);
  });
});

describe('Updates, a screen everyone sees', () => {
  it('has a line for each day, person and source, newest first', () => {
    expect(lines().map((l) => [l.day, l.person.name, l.source, l.text])).toEqual([
      ['2026-11-15', 'Ash', 'Papers filed on the Mac', '1 new paper for Ash'],
      ['2026-11-13', 'Ash', 'Example Health', '1 diagnosis changed for Ash, 1 result changed; 1 diagnosis no longer listed as current, a result flagged out of range'],
      ['2026-11-13', 'Bea', 'Example Health', '1 new result for Bea'],
      ['2026-11-10', 'Ash', 'Example Health', '2 new results for Ash, 1 new diagnosis; 1 diagnosis now listed as current'],
      ['2026-11-10', 'Bea', 'Example Health', '1 new result for Bea'],
    ]);
  });

  it('counts and names nothing of the A1c marked private after it came: medrec’s open leaves it out', () => {
    const nov13 = lineOf(lines(), ash.person, ash.changes![1]!.id)!;
    const named = nov13.entries.flatMap((e) => [...e.added, ...e.changed.map((c) => c.id), ...e.derived.map((d) => d.id)]);
    expect(named).not.toContain(a1c.id);
    expect(ash.changes![1]!.added).toContain(a1c.id);
  });

  it('opens the one item a line names, else the line’s own page', () => {
    expect(lines().map((l) => l.route.name)).toEqual(['item', 'updates', 'item', 'updates', 'item']);
  });

  it('leaves out a person whose history the Mac can’t read', () => {
    const unreadable = lines((id) => (id === ash.person ? { ...ash, changesUnreadable: true } : store.index(id)));
    expect(unreadable.map((l) => l.person.name)).toEqual(['Bea', 'Bea']);
  });
});

describe('what Updates leaves out, judged again by the private list read now', () => {
  const privacy = ash.privacy as Extract<NonNullable<PersonIndex['privacy']>, { kind: 'known' }>;
  const marking = (more: Partial<Record<'records' | 'events', [string, string][]>>): PersonIndex => ({
    ...ash,
    privacy: { ...privacy, records: new Map([...privacy.records, ...(more.records ?? [])]), events: new Map([...privacy.events, ...(more.events ?? [])]) },
  });
  const withAsh = (idx: PersonIndex) => lines((id) => (id === ash.person ? idx : store.index(id)));
  const nov10 = ash.changes!.find((e) => e.at.startsWith('2026-11-10'))!;
  const glucose = nov10.added.find((id) => ash.records.find((r) => r.id === id)?.display?.includes('Glucose'))!;

  it('leaves out a person whose items are all held back', () => {
    expect(withAsh({ ...ash, privacy: { kind: 'held', why: 'behind', text: 'behind' } }).map((l) => l.person.name)).toEqual(['Bea', 'Bea']);
  });

  it('counts a line again without a record marked private since medrec wrote the views', () => {
    const line = withAsh(marking({ records: [[glucose, 'household']] })).find((l) => l.day === '2026-11-10' && l.person.name === 'Ash')!;
    expect(line.text).toBe('1 new diagnosis for Ash, 1 new result; 1 diagnosis now listed as current');
    expect(line.entries.flatMap((e) => e.added)).not.toContain(glucose);
  });

  it('never counts again more than medrec’s open did: a removal open left out stays out', () => {
    const e = { ...nov10, added: [...nov10.added], removed: [{ id: 'r_removedwhileprivate0' }], open: { ...nov10.open, removed: {} } };
    const out = openEntry(marking({ records: [[glucose, 'household']] }), e)!;
    expect([out.counts.removed, out.counts.added]).toEqual([{}, { condition: 1, result: 1 }]);
  });

  it('never counts an id no longer here beyond what is left of open', () => {
    const e = { ...nov10, added: [...nov10.added, 'r_notintheindexnow00'] };
    const out = openEntry(marking({ records: [[glucose, 'household']] }), e)!;
    expect(out.counts.added).toEqual({ condition: 1, result: 1 });
    expect(out.added).not.toContain('r_notintheindexnow00');
  });

  it('lists no more removals on a line’s page than open counts', () => {
    const e = { ...nov10, removed: [{ id: 'r_removedwhileprivate0' }], open: { ...nov10.open, removed: {} } };
    expect(openEntry(ash, e)!.removed).toEqual([]);
  });

  it('leaves out a claim of a private visit', () => {
    const claimed = { ...nov10, added: [glucose], open: { ...nov10.open, added: { result: 1 } }, openDerived: [] };
    expect(openEntry(ash, claimed, (id) => id === glucose)).toBeUndefined();
  });

  it('gives a line’s own page its month', () => {
    expect(lines().find((l) => l.day === '2026-11-13' && l.person.name === 'Ash')!.route).toMatchObject({ name: 'updates', month: '2026-11' });
  });
});

describe('a month that can’t be read', () => {
  it('says why, and makes the app read the folder again by itself', async () => {
    const files = changeFiles();
    const month = Object.keys(files).find((f) => f.startsWith(`views/${ash.person}/changes-2026-11.`))!;
    const other = new Store(folderOf(Object.fromEntries(Object.entries(files).filter(([f]) => f !== month))));
    await other.load();
    const idx = other.index(ash.person)!;
    expect([idx.changesRead?.has('2026-11'), idx.changeMonthsUnread?.get('2026-11'), other.mayBring()]).toEqual([false, 'medrec’s history has not arrived yet', true]);
  });
});

describe('a month’s lines', () => {
  it('go by the month of medrec’s file, though a line’s local day is in the month before', () => {
    const e = { ...ash.changes![0]!, id: 'g_boundary00000000000', at: '2026-12-01T02:00:00Z' };
    const line = updateLines(store.household, (id) => (id === ash.person ? { ...ash, changes: [e] } : undefined), store.household.sources, 'America/New_York')[0]!;
    expect(line.day).toBe('2026-11-30');
    expect([linesInMonth([line], '2026-12').length, linesInMonth([line], '2026-11').length]).toEqual([1, 0]);
  });
});

describe('a visit an update names', async () => {
  // The fill events of scripts/medicine-fixtures.mjs: a fill is an event, private with its records.
  const meds = new Store(folderOf(medicineFiles()));
  await meds.load();
  const idx = meds.index(meds.household.people.find((p) => p.name === 'Ash Example')!.id)!;
  const fills = personEvents(idx, meds.household, '2026-11-29').filter((e) => e.kind === 'fill' && !eventPrivate(e, idx));
  const fill = fills[0]!;
  const events = (i: PersonIndex) => (id: string) => personEvents(i, meds.household, '2026-11-29').find((e) => e.id === id);
  const owed = { ...ash.changes![0]!, id: 'g_visitonly000000000', added: [], changed: [], removed: [], derived: [], openDerived: [{ what: 'new_share_owed' as const, id: fill.id }], open: { added: {}, changed: {}, removed: {}, derived: { new_share_owed: { event: 1 } } } };
  const privacy = idx.privacy as Extract<NonNullable<PersonIndex['privacy']>, { kind: 'known' }>;

  it('is named while it is not private', () => {
    expect(openEntry(idx, owed, undefined, events(idx))?.derived.map((d) => d.id)).toEqual([fill.id]);
  });

  it('is left out, and the line with it, when a record of the fill is marked private since', () => {
    const marked: PersonIndex = { ...idx, privacy: { ...privacy, records: new Map([...privacy.records, [fill.recorded[0]!.id, 'household']]) } };
    expect(openEntry(marked, owed, undefined, events(marked))).toBeUndefined();
  });

  it('is taken for private when it cannot be found', () => {
    expect(openEntry(idx, { ...owed, openDerived: [{ what: 'new_share_owed', id: 'e_notinthesefolders000' }] }, undefined, events(idx))).toBeUndefined();
  });

  it('opens on the visit’s page when a line names it alone', () => {
    const line = updateLines(meds.household, (id) => (id === idx.person ? { ...idx, changes: [owed] } : undefined), meds.household.sources)[0]!;
    expect(line.route).toEqual({ name: 'event', person: idx.person, id: fill.id });
  });
});
