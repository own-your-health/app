// Prescriptions, fills and pharmacy claims as medrec 0.9.18 writes them
// (scripts/medicine-fixtures.mjs): medicines.json says each medicine's
// refills, when it runs out and what was paid, and what of it is private.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import type { PersonIndex } from '../src/model/types';
import { fillPrivate, lineOf, medicinePage, openSupply } from '../src/next/medicine';
import { whoseText } from '../src/next/medicineView';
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

  it('say nothing to a list everyone sees once a fill is marked after the view was written: medrec’s numbers could tell of it', () => {
    const fills = lineOf(ash, [twenty.id])!.fills;
    const known = ash.privacy!;
    if (known.kind !== 'known') throw new Error('Ash’s private items were not read');
    const marking = (day: string): PersonIndex => ({ ...ash, privacy: { ...known, records: new Map([...known.records, [fills.find((f) => f.date === day)!.record, 'Marked since']]) } });
    // The newest fill, whose date and supply the run-out date is worked out from, and an older one, which the refills count.
    expect(fillPrivate(marking('2026-11-01'), fills.find((f) => f.date === '2026-11-01')!)).toBe('Marked since');
    expect([openSupply(marking('2026-11-01'), [twenty.id]), openSupply(marking('2026-07-21'), [twenty.id])]).toEqual([{}, {}]);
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

describe('medicines, where medrec’s list of them is not read', () => {
  const without = (change: (files: Record<string, string>) => void) => {
    const files = medicineFiles();
    change(files);
    return new Store(folderOf(files));
  };
  const noMedicines = (files: Record<string, string>) => {
    for (const f of Object.keys(files)) if (/\/medicines\.[0-9a-f]+\.json$/.test(f)) delete files[f];
  };

  it('give the page what the records say of the fills, and why the rest is missing', async () => {
    const late = without(noMedicines);
    await late.load();
    const idx = late.index(ash.person)!;
    const page = medicinePage(idx, twenty.id, TODAY)!;
    expect([idx.medicines, page.refills, page.runsOut, page.paidThisYear]).toEqual([undefined, undefined, undefined, undefined]);
    expect(page.fills.map((f) => f.date)).toEqual(['2026-11-01', '2026-07-21']);
    expect(page.unsaid).toBe('medrec’s list of medicines has not arrived yet, so refills, what was paid and when it runs out are not shown.');
  });

  it('are part of what a read is compared by, so a list that comes later is drawn', async () => {
    const late = without(noMedicines);
    await late.load();
    expect(late.snapshot).not.toBe(store.snapshot);
  });

  it('say the summary is the trouble when views.json cannot be read, not the medrec release', async () => {
    const broken = without((files) => {
      files['views/views.json'] = '{';
    });
    await broken.load();
    expect(medicinePage(broken.index(ash.person)!, twenty.id, TODAY)!.unsaid).toBe('This folder’s summary couldn’t be read, so refills, what was paid and when it runs out are not shown.');
  });
});

describe('a medicine’s page with several prescriptions', () => {
  const page = medicinePage(ash, twenty.id, TODAY)!;
  const other = { ...page.item, latest: { ...page.item.latest, id: 'r_other', fields: { ...page.item.latest.fields, dosage: 'Take 2 tablets by mouth daily' } } };

  it('says whose the dose, prescriber, refills and good-until date are, and that it was filled only where it was', () => {
    const opened = { ...page, item: other, prescriptions: [page.item, other] };
    expect(whoseText(opened)).toBe('Its status is that of Take 2 tablets by mouth daily, one of the 2 prescriptions below; the dose, prescriber, refills and good-until date are those of Take 1 tablet by mouth daily, the newest filled.');
    // Two prescriptions with no fill: the one medrec takes the facts from is the newest, not the newest filled.
    const noFills = medicinePage({ ...ash, medicines: ash.medicines!.map((m) => ({ ...m, prescriptions: m.prescriptions.map((p) => ({ ...p, fills: [] })) })) }, twenty.id, TODAY)!;
    expect(noFills.factsFilled).toBe(false);
    expect(whoseText({ ...noFills, item: other, prescriptions: [noFills.item, other] })).toMatch(/those of Take 1 tablet by mouth daily, the newest\.$/);
  });

  it('says, without medrec’s list, when the dose shown is the newest record’s', () => {
    const fallback = { ...page, factsOf: undefined, doseFromNewest: true as const, prescriptions: [page.item, other] };
    expect(whoseText(fallback)).toBe('Its status is that of Take 1 tablet by mouth daily, one of the 2 prescriptions below; the dose is that of the newest record of it.');
  });
});
