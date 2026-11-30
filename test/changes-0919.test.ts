// The history of two people's data updates as medrec 0.9.19 writes it
// (scripts/change-fixtures.mjs): what each import, the papers filed and a
// mark made of their records, and what Updates says of it, a screen
// everyone sees.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { lineOf, updateLines } from '../src/next/updates';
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
