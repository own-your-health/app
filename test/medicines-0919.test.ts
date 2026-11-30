// The medicines of scripts/medicine-fixtures.mjs as medrec 0.9.19 writes
// them, the plan's claims naming the drug as a pharmacy plan prints it: the
// same NDC is the same product, so nothing says the product changed.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { lineOf, medicinePage } from '../src/next/medicine';
import { folderOf, medicineFiles } from './helpers';

const store = new Store(folderOf(medicineFiles('0919')));
await store.load();
const ash = store.index(store.household.people.find((p) => p.name === 'Ash Example')!.id)!;
const twenty = ash.records.find((r) => r.kind === 'medication' && r.date?.startsWith('2026-07-20'))!;

describe('medicines, as medrec 0.9.19 writes them', () => {
  it('make no product change of a claim that names the drug otherwise', () => {
    const line = lineOf(ash, [twenty.id])!;
    expect(line.fills.find((f) => f.date === '2026-08-20')?.product).toBe('LISINOPRIL 20MG TAB');
    expect([line.changes, line.open.changes]).toEqual([[], []]);
  });

  it('give the page the same refills, run-out day and paid total as 0.9.18', () => {
    const page = medicinePage(ash, twenty.id, '2026-11-29')!;
    expect([page.refills, page.runsOut, page.paidThisYear?.map((s) => [s.paid.amount, s.fills])]).toEqual([{ left: 1, allowed: 2 }, '2026-12-01', [['21.00', 3]]]);
  });
});
