// A portal's own bills and payments (medrec 0.9.15's `bill` and `payment`
// kinds), as medrec 0.9.15 writes them (scripts/source-bill-fixtures.mjs):
// a partly paid bill with its statement, a balanced one, a payment at a visit
// above its claim, one toward a visit with no bill, and a subscription in the
// month of a private visit. The Oct 8 payment is marked private.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { billList, portalBill } from '../src/model/billing';
import { itemPrivate, recordPrivate } from '../src/model/private';
import { KIND_LABELS } from '../src/model/records';
import { householdEvents } from '../src/next/calendar';
import { providerPage } from '../src/next/provider';
import type { MarkRequest, PendingMark } from '../src/model/types';
import { billEvent, apartMarks, billPrivate, billPaperIds, deskPayments, forShared, paidToward, openBills, paidBills, paymentText, sharedDesk, sharedOpen, subscriptionShares, unbilledShares, visitPapers, visitPayments } from '../src/next/money';
import { folderOf, sourceBillFiles } from './helpers';

const store = new Store(folderOf(sourceBillFiles()));
await store.load();
const idx = store.index(store.household.people.find((p) => p.name === 'Ash Example')!.id)!;
const TODAY = '2026-11-29';
const events = householdEvents(store.household, (id) => store.index(id), TODAY).filter((x) => x.person.id === idx.person);
const on = (day: string) => events.find((x) => x.event.start.startsWith(day))!;
const record = (kind: string, day: string) => idx.records.find((r) => r.kind === kind && r.date?.startsWith(day))!;
const [checkupBill, recheckBill] = [record('bill', '2026-09-03'), record('bill', '2026-09-17')];
const statement = idx.documents.find((d) => d.doc_type === 'bill')!;

describe('a portal’s own bills', () => {
  it('are records of kind bill and payment, and each bill is a bill by its record, its statement its paper', () => {
    expect([KIND_LABELS.bill, KIND_LABELS.payment]).toEqual(['Bill', 'Payment']);
    const bills = billList(idx);
    expect(bills.map((b) => [b.doc.id, b.provider, b.date, b.amount, b.left ?? null, b.settled])).toEqual([
      [recheckBill.id, 'Example Health', '2026-09-17', { amount: '30.00', currency: 'USD' }, null, true],
      [checkupBill.id, 'Example Health', '2026-09-03', { amount: '30.00', currency: 'USD' }, { amount: '10.00', currency: 'USD' }, false],
    ]);
    const checkup = bills.find((b) => b.doc.id === checkupBill.id)!;
    expect([checkup.source?.record?.id, checkup.source?.papers.map((d) => d.id), checkup.doc.path]).toEqual([checkupBill.id, [statement.id], statement.path]);
    expect(bills.some((b) => b.doc.id === statement.id)).toBe(false);
  });

  it('ask what they say the person is responsible for, net of nothing: the partly paid one matches its claim', () => {
    const open = openBills(idx, events, TODAY);
    expect(open.map((o) => [o.bill.doc.id, o.verdict, o.asked, o.claimSays, o.cents])).toEqual([[checkupBill.id, 'matches', 3000, 3000, 1000]]);
  });

  it('written by medrec 0.9.16, ask what it says they ask in all, and its asks_less then stands', () => {
    const calls = idx.bills!.calls.filter((c) => c.document !== checkupBill.id);
    const said = { reason: 'asks_less' as const, document: checkupBill.id, asked: { amount: '10.00', currency: 'USD' }, askedInAll: { amount: '25.00', currency: 'USD' }, owed: { amount: '30.00', currency: 'USD' } };
    const later: typeof idx = { ...idx, bills: { ...idx.bills!, calls: [...calls, said] } };
    expect(billList(later).find((b) => b.doc.id === checkupBill.id)!.amount).toEqual({ amount: '25.00', currency: 'USD' });
    expect(openBills(later, events, TODAY).map((o) => [o.verdict, o.asked, o.claimSays])).toEqual([['differs', 2500, 3000]]);
  });

  it('without what they ask in all, add back to what is due only what they paid by their own word, or what payments say of them', () => {
    const paidCheckup = record('payment', '2026-09-22');
    const without = (r: (typeof idx.records)[number], ...keys: string[]) => ({ ...r, fields: Object.fromEntries(Object.entries(r.fields).filter(([k]) => !keys.includes(k))) });
    const change = (bill: (r: (typeof idx.records)[number]) => typeof r, payment: (r: (typeof idx.records)[number]) => typeof r = (r) => r): typeof idx => ({ ...idx, records: idx.records.map((r) => (r.id === checkupBill.id ? bill(r) : r.id === paidCheckup.id ? payment(r) : r)) });
    const amount = (x: typeof idx) => billList(x).find((b) => b.doc.id === checkupBill.id)!.amount;
    // Its own patient_paid: $10.00 due and $20.00 paid.
    expect(amount(change((r) => without(r, 'patient_responsibility')))).toEqual({ amount: '30.00', currency: 'USD' });
    // Else the payment whose record names it, by that part's amount.
    const bare = (r: (typeof idx.records)[number]) => without(r, 'patient_responsibility', 'patient_paid');
    expect(amount(change(bare))).toEqual({ amount: '30.00', currency: 'USD' });
    // Its one part with no amount of its own: the payment's.
    const noAmount = (r: (typeof idx.records)[number]) => ({ ...r, fields: { ...r.fields, detail: [{ type: 'payment', bill: checkupBill.id }] } });
    expect(amount(change(bare, noAmount))).toEqual({ amount: '30.00', currency: 'USD' });
    // One bills.json put on it only for equalling what is owed names no bill: it is not added back.
    const namesNone = (r: (typeof idx.records)[number]) => ({ ...r, fields: { ...r.fields, detail: [{ type: 'payment', amount: { amount: '20', currency: 'USD' } }] } });
    expect(amount(change(bare, namesNone))).toEqual({ amount: '10.00', currency: 'USD' });
  });

  it('cancelled, are no bill, and nor is the statement only they list', () => {
    const states = new Map(idx.bills!.states);
    const state = states.get(checkupBill.id)!;
    states.set(checkupBill.id, { ...state, source: { ...state.source!, status: 'cancelled' } });
    const later: typeof idx = { ...idx, bills: { ...idx.bills!, states } };
    expect(billList(later).map((b) => b.doc.id)).toEqual([recheckBill.id]);
    expect(visitPapers(later, on('2026-09-03').event)).toEqual([]);
    expect(visitPapers(later, on('2026-09-17').event).map((d) => d.id)).toEqual([recheckBill.id]);
    expect(openBills(later, events, TODAY)).toEqual([]);
  });

  it('are in the visit bills.json names, and the statement they list in no other', () => {
    expect([billEvent(idx, events, billList(idx).find((b) => b.doc.id === checkupBill.id)!.doc)?.event.start, billEvent(idx, events, billList(idx).find((b) => b.doc.id === recheckBill.id)!.doc)?.event.start]).toEqual(['2026-09-03', '2026-09-17']);
    expect(on('2026-09-17').event.papers.map((p) => p.doc.id)).toContain(statement.id);
    expect([visitPapers(idx, on('2026-09-03').event).map((d) => d.id), visitPapers(idx, on('2026-09-17').event).map((d) => d.id)]).toEqual([[checkupBill.id], [recheckBill.id]]);
  });

  it('are paid by the payments their records give, said as payments', () => {
    const paid = paidBills(idx, events).find((p) => p.bill.doc.id === recheckBill.id)!;
    expect(paid.bill.payments.map((p) => paymentText(p, true))).toEqual(['$30.00, payment Sep 25, 2026']);
  });

  it('are private by their record id, and with a statement they list', () => {
    const checkup = billList(idx).find((b) => b.doc.id === checkupBill.id)!;
    expect(billPrivate(idx, checkup.doc, on('2026-09-03'))).toBeUndefined();
    // As medrec writes it of a bill the household marks private: by its record id.
    const privacy = idx.privacy!;
    if (privacy.kind !== 'known') throw new Error('private.json not read');
    const marked: typeof idx = { ...idx, privacy: { ...privacy, records: new Map([...privacy.records, [checkupBill.id, 'household']]) } };
    expect(billPrivate(marked, checkup.doc, on('2026-09-03'))).toBe('household');
    expect(sharedOpen(marked, openBills(marked, events, TODAY))).toEqual([]);
    // And with its statement, as private.json has a document.
    const paper: typeof idx = { ...idx, privacy: { ...privacy, documents: new Map([...privacy.documents, [statement.id, 'household']]) } };
    expect(billPrivate(paper, checkup.doc, on('2026-09-03'))).toBe('household');
  });
});

describe('a portal’s payments', () => {
  it('toward a visit with no bill lower what is not billed yet, and meet it when they are all of it', () => {
    expect(unbilledShares(idx, events).map((u) => [u.event.event.start, u.cents, u.paid ?? null, u.private ?? null])).toEqual([
      ['2026-11-12', 1000, null, 'household'],
      ['2026-10-20', 3000, 2000, null],
    ]);
    expect(visitPayments(idx, on('2026-10-20').event).map((p) => [p.provider, p.on, p.cents])).toEqual([['Example Health', '2026-10-20', 2000]]);
  });

  it('above what a visit’s claims say are worth a call, with the receipts paid at the desk', () => {
    const desk = deskPayments(idx, events);
    expect(desk.map((d) => [d.id, d.receipt ?? null, d.on, d.provider, d.cents, d.claimSays, d.event?.event.start])).toEqual([[record('payment', '2026-10-08').id, null, '2026-10-08', 'Example Health', 4000, 2500, '2026-10-08']]);
  });

  it('of a subscription in the month of a visit whose claim asks a share are worth a call', () => {
    expect(subscriptionShares(idx, events).map((x) => [x.id, x.cents, x.claimSays, x.period, x.event?.event.start])).toEqual([[record('payment', '2026-11-01').id, 1500, 1000, { start: '2026-11-01', end: '2026-11-30' }, '2026-11-12']]);
  });

  it('are private as private.json says, and keep what they pay off a shared screen', () => {
    const paidMore = record('payment', '2026-10-08');
    expect([recordPrivate(idx, paidMore.id), recordPrivate(idx, record('payment', '2026-10-20').id)]).toEqual(['household', undefined]);
    expect(sharedDesk(deskPayments(idx, events))).toEqual([]);
    // The subscription is not private, but the visit and claim it is beside are.
    expect([recordPrivate(idx, record('payment', '2026-11-01').id), sharedDesk(subscriptionShares(idx, events))]).toEqual([undefined, []]);
    // A share a private payment met is not asked again on a shared screen.
    expect(unbilledShares(idx, events, true).filter((u) => !u.private).map((u) => u.event.event.start)).toEqual(['2026-10-20']);
  });
});

describe('what the review of 0.9.15 asked', () => {
  const privacy = idx.privacy!;
  if (privacy.kind !== 'known') throw new Error('private.json not read');
  const withPrivate = (kind: 'records' | 'documents' | 'events', id: string): typeof idx => ({ ...idx, privacy: { ...privacy, [kind]: new Map([...privacy[kind], [id, 'household']]) } });

  it('a portal’s private payment says only that it paid, on a shared screen', () => {
    const paid = paidBills(idx, events).filter((p) => p.bill.doc.id === recheckBill.id);
    const marked = withPrivate('records', record('payment', '2026-09-25').id);
    expect(forShared(marked, paid)[0]!.bill.payments).toEqual([{ from: 'payment' }]);
    expect(forShared(idx, paid)[0]!.bill.payments[0]!.on).toBe('2026-09-25');
  });

  it('a portal’s bill is private on search with a statement it lists, or its visit', () => {
    expect(itemPrivate(idx, 'bill', checkupBill.id)).toBeUndefined();
    expect(itemPrivate(withPrivate('documents', statement.id), 'bill', checkupBill.id)).toBe('household');
    expect(itemPrivate(withPrivate('events', on('2026-09-03').event.id), 'bill', checkupBill.id)).toBe('household');
    // A payment, with the private claims it paid toward.
    const cast = record('payment', '2026-10-20');
    expect([itemPrivate(idx, 'payment', cast.id), itemPrivate(withPrivate('records', on('2026-10-20').event.claims[0]!.record.id), 'payment', cast.id)]).toEqual([undefined, 'household']);
  });

  it('a mark made on a statement before its portal’s bill was read stays on the bill, not counted, and a waiting one counts', () => {
    const mark = { payment: { from: 'household' as const, id: 'pay-1', on: '2026-09-21', amount: { amount: '10.00', currency: 'USD' } }, document: statement.id };
    const later: typeof idx = { ...idx, bills: { ...idx.bills!, markedOnSource: [mark] } };
    expect(portalBill(later, checkupBill.id)!.source!.marked).toEqual([mark.payment]);
    expect(portalBill(idx, checkupBill.id)!.source!.marked).toEqual([]);
    expect(billPaperIds(idx, billList(idx).find((b) => b.doc.id === checkupBill.id)!).has(statement.id)).toBe(true);
  });

  it('what a visit’s payments paid toward its share is what not_billed says, and a refund pays nothing', () => {
    const claims = on('2026-10-20').event.claims.map((c) => c.record.id);
    expect(paidToward(idx, claims).cents).toBe(2000);
    const said = idx.bills!.notBilled.map((n) => (n.claims.some((c) => claims.includes(c)) ? { ...n, paidToward: { amount: '5.00', currency: 'USD' } } : n));
    expect(paidToward({ ...idx, bills: { ...idx.bills!, notBilled: said } }, claims).cents).toBe(500);
    const unsaid = idx.bills!.notBilled.filter((n) => !n.claims.some((c) => claims.includes(c)));
    const refund = idx.bills!.payments.map((p) => (p.record === record('payment', '2026-10-20').id ? { ...p, refund: true as const } : p));
    expect(paidToward({ ...idx, bills: { ...idx.bills!, notBilled: unsaid } }, claims).cents).toBe(2000);
    expect(paidToward({ ...idx, bills: { ...idx.bills!, notBilled: unsaid, payments: refund } }, claims).cents).toBe(0);
  });

  const indexes = (x: typeof idx) => new Map(store.household.people.map((p) => [p.id, p.id === idx.person ? x : store.index(p.id)!]));
  const page = (x: typeof idx, everyone: boolean) => providerPage({ household: store.household, indexes: indexes(x), today: TODAY, marks: [] }, { person: idx.person, id: record('claim', '2026-09-17').id, field: 'provider' }, everyone)!;
  const listed = (x: typeof idx, everyone: boolean) => page(x, everyone).bills.filter((b) => b.item.bill.doc.id === checkupBill.id).map((b) => b.private ?? null);

  it('a private portal’s bill is off everyone’s provider page, by its record, its statement or its visit, and marked on its person’s', () => {
    expect([listed(idx, true), listed(idx, false)]).toEqual([[null], [null]]);
    for (const marked of [withPrivate('records', checkupBill.id), withPrivate('documents', statement.id), withPrivate('events', on('2026-09-03').event.id)]) {
      expect(listed(marked, true)).toEqual([]);
      expect(listed(marked, false)).toEqual(['household']);
    }
  });

  it('a payment toward a private bill is private with it, on search too', () => {
    const paid = record('payment', '2026-09-22');
    expect([itemPrivate(idx, 'payment', paid.id), itemPrivate(withPrivate('documents', statement.id), 'payment', paid.id)]).toEqual([undefined, 'household']);
  });

  it('what not_billed says is summed over every row for a charge’s claims', () => {
    const claims = on('2026-10-20').event.claims.map((c) => c.record.id);
    const row = idx.bills!.notBilled.find((n) => n.claims.some((c) => claims.includes(c)))!;
    const two = [...idx.bills!.notBilled.filter((n) => n !== row), { ...row, paidToward: { amount: '12.00', currency: 'USD' } }, { ...row, provider: 'Example Health Clinic', paidToward: { amount: '8.00', currency: 'USD' } }];
    expect(paidToward({ ...idx, bills: { ...idx.bills!, notBilled: two } }, claims).cents).toBe(2000);
  });

  it('a mark waiting on a statement a portal’s bill lists is shown on the bill, and not counted, as medrec keeps it once filed', () => {
    const request: MarkRequest = { schema: 'medrec-request/v1', id: 'x_aaaaaaaaaaaaaaaaaaaa', requested_at: '2026-11-22T20:00:00Z', requested_by: {}, app: { name: 'own-your-health-app', version: '0.1.0' }, paid: { person: idx.person, document: statement.id, on: '2026-11-20', amount: '10.00' } };
    const waiting: PendingMark[] = [{ file: 'a.json', request, cancellable: true }];
    const checkup = billList(idx).find((b) => b.doc.id === checkupBill.id)!;
    expect(apartMarks(idx, checkup, waiting)).toEqual(waiting);
    expect(openBills(idx, events, TODAY, waiting).map((o) => [o.cents, !!o.marked])).toEqual([[1000, false]]);
  });
});
