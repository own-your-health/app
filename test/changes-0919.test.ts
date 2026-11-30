// The history of two people's data updates as medrec 0.9.19 writes it
// (scripts/change-fixtures.mjs): what each import, the papers filed and a
// mark made of their records, and what Updates says of it, a screen
// everyone sees.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { lineOf, openEntry, updateLines } from '../src/next/updates';
import type { PersonIndex } from '../src/model/types';
import { changeFiles, folderOf } from './helpers';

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

  it('leaves out a private visit a derived line names, and the line with it when nothing is left', () => {
    const e = { ...nov10, id: 'c_visitonly', added: [], changed: [], removed: [], derived: [], openDerived: [{ what: 'new_share_owed' as const, id: 'e_privatevisit000000000' }], open: { added: {}, changed: {}, removed: {}, derived: { new_share_owed: { event: 1 } } } };
    expect(openEntry(ash, e)?.derived.map((d) => d.id)).toEqual(['e_privatevisit000000000']);
    expect(openEntry(marking({ events: [['e_privatevisit000000000', 'household']] }), e)).toBeUndefined();
  });

  it('opens a visit a line names alone on the visit’s page', () => {
    const e = { ...nov10, id: 'c_visitonly', added: [], changed: [], removed: [], derived: [], openDerived: [{ what: 'new_share_owed' as const, id: 'e_somevisit00000000000' }], open: { added: {}, changed: {}, removed: {}, derived: { new_share_owed: { event: 1 } } } };
    const line = withAsh({ ...ash, changes: [e] }).find((l) => l.person.name === 'Ash')!;
    expect(line.route).toEqual({ name: 'event', person: ash.person, id: 'e_somevisit00000000000' });
  });

  it('gives a line’s own page its month', () => {
    expect(lines().find((l) => l.day === '2026-11-13' && l.person.name === 'Ash')!.route).toMatchObject({ name: 'updates', month: '2026-11' });
  });
});

describe('a month that can’t be read', () => {
  it('says why, and is read again when asked after that is forgotten', async () => {
    const files = changeFiles();
    const month = Object.keys(files).find((f) => f.startsWith(`views/${ash.person}/changes-2026-11.`))!;
    const other = new Store(folderOf(Object.fromEntries(Object.entries(files).filter(([f]) => f !== month))));
    await other.load();
    const idx = other.index(ash.person)!;
    expect([idx.changesUnread, idx.changesRead?.has('2026-11'), idx.changeMonthsUnread?.get('2026-11')]).toEqual([undefined, false, 'medrec’s history has not arrived yet']);
    other.forgetMonth('2026-11');
    expect(idx.changeMonthsUnread?.has('2026-11')).toBe(false);
    await other.changeMonth('2026-11');
    expect(idx.changeMonthsUnread?.get('2026-11')).toBe('medrec’s history has not arrived yet');
  });
});
