// medrec 0.9.13's two additions to a bill: an amount due inferred as the
// invoice's only amount (`amount_due_from`, on the paper's statement and in
// bills.json), and a payment that matches another visit's claim (`conflict`
// in bills.json). The lists are medrec's own (scripts/rule-fixtures.mjs and
// the sample), with only the 0.9.13 field set on them, by the contract's text.
import { describe, expect, it } from 'vitest';
import { billList, inferredDue, INFERRED } from '../src/model/billing';
import { parseBills } from '../src/model/bills';
import type { Privacy } from '../src/model/private';
import type { MedDocument, PersonIndex } from '../src/model/types';
import { householdEvents } from '../src/next/calendar';
import { conflictText, otherVisit } from '../src/next/conflict';
import { inDoubt, paidBills } from '../src/next/money';
import { demo, personNamed } from './demo-data';
import { fixture } from './helpers';

const TODAY = '2026-11-22';
const { household, indexes } = demo();
const robinId = personNamed(household, 'Robin Example').id;
const robin = indexes.get(robinId)!;
const events = (idx: PersonIndex) => householdEvents(household, (id) => (id === robinId ? idx : indexes.get(id)), TODAY).filter((x) => x.person.id === robinId);

const raw = () => fixture<Record<string, unknown> & { person: string; bills: Record<string, Record<string, unknown>> }>('rules/bills.json');
const PERSON = raw().person;
const [LAB] = Object.keys(raw().bills) as [string];
/** medrec's list with one bill given more fields. */
const stateWith = (extra: Record<string, unknown>) => parseBills({ ...raw(), bills: { ...raw().bills, [LAB]: { ...raw().bills[LAB], ...extra } } }, PERSON).states.get(LAB)!;

describe('bills.json of 0.9.13', () => {
  it('says an amount was inferred for any `amount_due_from`, a value this app does not know too', () => {
    expect([stateWith({ amount_due_from: 'only_amount' }).inferred, stateWith({ amount_due_from: 'a_later_way' }).inferred, stateWith({ amount_due_from: 7 }).inferred]).toEqual([true, true, true]);
    expect([stateWith({}).inferred, stateWith({ amount_due_from: null }).inferred]).toEqual([undefined, undefined]);
  });

  it('takes a conflict with its claim and visit, whatever its reason, and none where it is absent or null', () => {
    expect(stateWith({ conflict: { reason: 'paid_equals_another_claim', claim: 'r_other', event: 'e_other' } }).conflict).toEqual({ reason: 'paid_equals_another_claim', claim: 'r_other', event: 'e_other' });
    expect(stateWith({ conflict: { reason: 'a_later_reason' } }).conflict).toEqual({ reason: 'a_later_reason' });
    expect(stateWith({ conflict: true }).conflict).toEqual({ reason: 'unknown' });
    expect([stateWith({}).conflict, stateWith({ conflict: null }).conflict]).toEqual([undefined, undefined]);
  });

  it('keeps what is paid and settled as it says, with a conflict', () => {
    const s = stateWith({ settled: true, conflict: { reason: 'paid_equals_another_claim', claim: 'r_other', event: 'e_other' } });
    expect([s.settled, s.payments.length]).toEqual([true, 3]);
  });
});

// Robin's bill from Mar 10, 2025's visit, paid by a receipt.
const paidDoc = robin.documents.find((d) => d.statement?.amount_due?.amount === '51.18')!;
const OTHER = events(robin).find((x) => x.event.start === '2026-10-01')!;
const otherClaim = OTHER.event.claims[0]!.record.id;
const CONFLICT = { reason: 'paid_equals_another_claim', claim: otherClaim, event: OTHER.event.id };

/** Robin's records with medrec's list saying more of the paid bill. */
function withState(extra: object, documents: MedDocument[] = robin.documents): PersonIndex {
  const state = robin.bills!.states.get(paidDoc.id)!;
  return { ...robin, documents, bills: { ...robin.bills!, states: new Map([...robin.bills!.states, [paidDoc.id, { ...state, ...extra }]]) } };
}
const billOf = (idx: PersonIndex) => billList(idx).find((b) => b.doc.id === paidDoc.id)!;

describe('an inferred amount', () => {
  it('is the paper’s, by its statement, or medrec’s list’s', () => {
    const inferred = robin.documents.map((d) => (d.id === paidDoc.id ? { ...d, statement: { ...d.statement, amount_due_from: 'only_amount' } } : d));
    expect([inferredDue(paidDoc), inferredDue(inferred.find((d) => d.id === paidDoc.id)!)]).toEqual([false, true]);
    const from = (v: unknown) => inferredDue({ ...paidDoc, statement: { ...paidDoc.statement, amount_due_from: v } });
    expect([from('a_later_way'), from(null), from(undefined)]).toEqual([true, false, false]);
    expect([billOf(robin).inferred, billOf({ ...robin, documents: inferred }).inferred, billOf({ ...robin, documents: inferred, bills: undefined }).inferred, billOf(withState({ inferred: true })).inferred]).toEqual([undefined, true, true, true]);
    expect(INFERRED).toBe('inferred: the invoice’s only amount');
  });
});

describe('a paid bill whose payment matches another visit’s claim', () => {
  const doubt = withState({ conflict: CONFLICT });
  const listed = (idx: PersonIndex, inDoubtToo = false) => paidBills(idx, events(idx), inDoubtToo).map((p) => p.bill.doc.id);

  it('stays paid, with nothing left, and is listed as in doubt instead of paid', () => {
    const b = billOf(doubt);
    expect([b.settled, b.left, inDoubt(b), b.conflict]).toEqual([true, undefined, true, CONFLICT]);
    expect([listed(robin), listed(robin, true), listed(doubt), listed(doubt, true)]).toEqual([[paidDoc.id], [], [], [paidDoc.id]]);
  });

  it('is not in doubt while it is not paid', () => {
    expect(inDoubt(billOf(withState({ conflict: CONFLICT, settled: false, left: { amount: '51.18', currency: 'USD' } })))).toBe(false);
  });

  it('says what was paid, that it matches what you owed for another visit, and names that visit where it may', () => {
    const b = billOf(doubt);
    const other = otherVisit(doubt, household, TODAY, b, false);
    expect(other?.id).toBe(OTHER.event.id);
    expect(conflictText(b, other)).toBe('Paid $51.18. That matches what you owed for another visit (Office visit, Oct 1, 2026), so it may not be for this one.');
    expect(conflictText(b)).toBe('Paid $51.18. That matches what you owed for another visit, so it may not be for this one.');
    // One not in these records is not named.
    expect(otherVisit(doubt, household, TODAY, billOf(withState({ conflict: { ...CONFLICT, event: 'e_notinthese' } })), false)).toBeUndefined();
  });

  it('names the other visit on a shared screen only when neither it nor its claim is private', () => {
    const known = robin.privacy as Extract<Privacy, { kind: 'known' }>;
    const privately = (p: Partial<Extract<Privacy, { kind: 'known' }>>): PersonIndex => ({ ...doubt, privacy: { ...known, ...p } });
    const visit = privately({ events: new Map([...known.events, [OTHER.event.id, 'mental_health']]) });
    const claim = privately({ records: new Map([...known.records, [otherClaim, 'mental_health']]) });
    const named = (idx: PersonIndex, shared: boolean) => otherVisit(idx, household, TODAY, billOf(idx), shared)?.id;
    expect([named(doubt, true), named(visit, true), named(claim, true), named(visit, false), named(claim, false)]).toEqual([OTHER.event.id, undefined, undefined, OTHER.event.id, OTHER.event.id]);
  });
});
