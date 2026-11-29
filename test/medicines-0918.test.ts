// Prescriptions, fills and pharmacy claims as medrec 0.9.18 writes them
// (scripts/medicine-fixtures.mjs): medicines.json says each medicine's
// refills, when it runs out and what was paid, and what of it is private.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import type { PersonIndex } from '../src/model/types';
import { fillPrivate, lineOf, medicinePage, openSupply } from '../src/next/medicine';
import { folderOf, medicineFiles } from './helpers';

const store = new Store(folderOf(medicineFiles()));
await store.load();
const of = (name: string) => store.index(store.household.people.find((p) => p.name === name)!.id)!;
const [ash, bea] = [of('Ash Example'), of('Bea Example')];
const TODAY = '2026-11-29';
const prescribed = (idx: typeof ash, day: string) => idx.records.find((r) => r.kind === 'medication' && r.date?.startsWith(day))!;
const twenty = prescribed(ash, '2026-07-20');
const omeprazole = prescribed(bea, '2026-10-01');

describe('medicines, as medrec 0.9.18 writes them', () => {
  it('are read for each person: two for Ash, one for Bea', () => {
    expect([ash.medicines?.length, bea.medicines?.length, ash.medicinesUnread, bea.medicinesUnread]).toEqual([2, 1, undefined, undefined]);
  });

  it('give the person’s own page every fill, the one a private claim tells of marked, and the year’s total with it', () => {
    const page = medicinePage(ash, twenty.id, TODAY)!;
    expect(page.fills.map((f) => [f.date, f.paid?.amount, f.paidFromClaim ?? false, !!f.private])).toEqual([
      ['2026-11-01', '7.00', false, false],
      ['2026-08-20', '7.00', true, true],
      ['2026-07-21', '7.00', true, false],
    ]);
    expect(page.paidThisYear?.map((s) => [s.paid.amount, s.fills])).toEqual([['21.00', 3]]);
    expect([page.refills, page.runsOut, page.nextRefill, page.validUntil]).toEqual([{ left: 1, allowed: 2 }, '2026-12-01', '2026-11-24', { day: '2027-07-20', past: false }]);
    expect(page.unsaid).toBeUndefined();
  });

  it('work out a shared screen’s numbers without the private fill: $14.00 of two fills, and no gap that would tell of it', () => {
    const line = lineOf(ash, [twenty.id])!;
    expect([line.derived.gaps.map((g) => g.days), line.open.gaps]).toEqual([[43], []]);
    expect(line.open.paidByYear.get('2026')?.map((s) => [s.paid.amount, s.fills])).toEqual([['14.00', 2]]);
  });

  it('give a list everyone sees when it runs out and its refills, the prescription holding no private fill', () => {
    expect(openSupply(ash, [twenty.id])).toEqual({ runsOut: '2026-12-01', refills: { left: 1, allowed: 2 } });
  });

  it('hide a prescription’s refills from a list everyone sees once one of its fills is marked after the view was written: the counts would tell of it', () => {
    const july = lineOf(ash, [twenty.id])!.fills.find((f) => f.date === '2026-07-21')!;
    const known = ash.privacy!;
    if (known.kind !== 'known') throw new Error('Ash’s private items were not read');
    const since: PersonIndex = { ...ash, privacy: { ...known, records: new Map([...known.records, [july.record, 'Marked since']]) } };
    expect(fillPrivate(since, july)).toBe('Marked since');
    expect(openSupply(since, [twenty.id])).toEqual({ runsOut: '2026-12-01' });
  });

  it('take a fill as private when a second claim of its day is', () => {
    const july = lineOf(ash, [twenty.id])!.fills.find((f) => f.date === '2026-07-21')!;
    const known = ash.privacy!;
    if (known.kind !== 'known') throw new Error('Ash’s private items were not read');
    const second: PersonIndex = { ...ash, privacy: { ...known, records: new Map([...known.records, ['r_second', 'Insurance']]) } };
    expect([fillPrivate(second, july), fillPrivate(second, { ...july, alsoClaims: ['r_second'] })]).toEqual([undefined, 'Insurance']);
  });

  it('say nothing to a list everyone sees of a medicine that is private whole', () => {
    const line = lineOf(bea, [omeprazole.id])!;
    expect([line.private, line.prescriptions[0]!.private]).toEqual([true, true]);
    expect(openSupply(bea, [omeprazole.id])).toEqual({});
  });
});
