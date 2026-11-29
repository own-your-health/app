// The same invented records as test/source-bills.test.ts, as medrec 0.9.17
// writes them (scripts/source-bill-fixtures.mjs 0.9.17): its events hold a
// portal's bills, their statements and its payments (B1 to B3), a visit with
// a live bill expects none, and each payment says how it was matched (`by`).
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { billList, portalBill } from '../src/model/billing';
import { householdEvents } from '../src/next/calendar';
import { openBills, paidToward, visitPapers } from '../src/next/money';
import { folderOf, sourceBillFiles } from './helpers';

const store = new Store(folderOf(sourceBillFiles('source-bills-0917')));
await store.load();
const idx = store.index(store.household.people.find((p) => p.name === 'Ash Example')!.id)!;
const TODAY = '2026-11-29';
const events = householdEvents(store.household, (id) => store.index(id), TODAY).filter((x) => x.person.id === idx.person);
const on = (day: string) => events.find((x) => x.event.start.startsWith(day))!;
const record = (kind: string, day: string) => idx.records.find((r) => r.kind === kind && r.date?.startsWith(day))!;
const checkupBill = record('bill', '2026-09-03');
const statement = idx.documents.find((d) => d.doc_type === 'bill')!;

describe('a portal’s own bills, as medrec 0.9.17 writes them', () => {
  it('say how each payment was matched: here every one by its own detail', () => {
    expect(idx.bills!.payments.flatMap((p) => p.applied.map((a) => a.by))).toEqual(['detail', 'detail', 'detail', 'detail']);
  });

  it('are what 0.9.15 made of them: the same bills, asking the same, with the same left', () => {
    expect(billList(idx).map((b) => [b.date, b.amount?.amount, b.left?.amount ?? null, b.settled])).toEqual([
      ['2026-09-17', '30.00', null, true],
      ['2026-09-03', '30.00', '10.00', false],
    ]);
    expect(openBills(idx, events, TODAY).map((o) => [o.bill.doc.id, o.verdict, o.cents])).toEqual([[checkupBill.id, 'matches', 1000]]);
    expect(paidToward(idx, on('2026-10-20').event.claims.map((c) => c.record.id)).cents).toBe(2000);
  });

  it('put the statement in its bill’s visit, and the bill and its payments on that visit through bills.json, not as things recorded there', () => {
    const checkup = on('2026-09-03').event;
    expect(checkup.papers.map((p) => p.doc.id)).toEqual([statement.id]);
    expect(checkup.recorded.filter((r) => r.kind === 'bill' || r.kind === 'payment')).toEqual([]);
    // On the visit's bills the statement is its bill's paper, so the bill is what is listed.
    expect(visitPapers(idx, checkup).map((d) => d.id)).toEqual([checkupBill.id]);
    expect(on('2026-09-17').event.papers).toEqual([]);
  });

  it('leave a visit with a live bill expecting none, and one with none still expecting it', () => {
    expect([on('2026-09-03').event.expected ?? [], on('2026-09-17').event.expected ?? []]).toEqual([[], []]);
    expect(on('2026-10-20').event.expected?.map((x) => x.what)).toEqual(['bill']);
  });

  it('count toward a bill only what a payment’s own detail matched, where bills.json says how', () => {
    // With no amount of its own to go by, the bill asks what it still owes plus what was paid on it.
    const fields = Object.fromEntries(Object.entries(checkupBill.fields).filter(([k]) => k !== 'patient_responsibility' && k !== 'patient_paid'));
    const bare: typeof idx = { ...idx, records: idx.records.map((r) => (r.id === checkupBill.id ? { ...r, fields } : r)) };
    const by = (how: 'detail' | 'equal') => ({ ...bare, bills: { ...bare.bills!, payments: bare.bills!.payments.map((p) => ({ ...p, applied: p.applied.map((a) => (a.bill === checkupBill.id ? { ...a, by: how } : a)) })) } });
    expect([portalBill(by('detail'), checkupBill.id)!.amount?.amount, portalBill(by('equal'), checkupBill.id)!.amount?.amount]).toEqual(['30.00', '10.00']);
  });
});
