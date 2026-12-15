// Bills on payment plans, as medrec 0.12.0 writes them
// (scripts/plan-fixtures.mjs): Ash's hospital bill is paid month by month and
// its plan pays a later statement too; their dental bill is private and Bea's
// bill has a missed payment.
import { describe, expect, it } from 'vitest';
import { Store } from '../src/data/store';
import { billList, openList, standsFor } from '../src/model/billing';
import { parseBills } from '../src/model/bills';
import { householdEvents, sharedEvents } from '../src/next/calendar';
import { forShared, openBills, paymentText } from '../src/next/money';
import { plannedBills, planState, planText, sharedPlans } from '../src/next/plans';
import { folderOf, planFiles } from './helpers';

const store = new Store(folderOf(planFiles()));
await store.load();
const TODAY = '2026-11-29';
const person = (name: string) => store.household.people.find((p) => p.name === name)!.id;
const [ASH, BEA] = [person('Ash Example'), person('Bea Example')];
const [ash, bea] = [store.index(ASH)!, store.index(BEA)!];
const asking = (idx: typeof ash, amount: string) => billList(idx).find((b) => b.amount?.amount === amount)!;
const [hospital, later, other, dental] = [asking(ash, '130.00'), asking(ash, '70.00'), asking(ash, '45.00'), asking(ash, '80.00')];
const eventsOf = (id: string) => householdEvents(store.household, (p) => store.index(p), TODAY).filter((x) => x.person.id === id);

const raw = () => {
  const files = planFiles();
  return JSON.parse(files[Object.keys(files).find((f) => f.startsWith(`views/${ASH}/bills.`))!]!) as { bills: Record<string, Record<string, unknown>>; worth_a_call: object[] };
};

describe('a bill on a payment plan', () => {
  it('is in no list of what is open, nor is another bill its plan pays; a bill of another account is', () => {
    expect(openList(ash).map((b) => b.doc.id)).toEqual([other.doc.id]);
    expect(openBills(ash, eventsOf(ASH), TODAY).map((b) => b.cents)).toEqual([4500]);
    expect(openList(bea)).toEqual([]);
  });

  it('stands for the later statement its plan pays, and neither replaces the other', () => {
    expect(ash.bills!.states.get(hospital.doc.id)!.replacedBy).toBe(later.doc.id);
    expect([hospital.replacedBy, later.replacedBy, later.planOn]).toEqual([undefined, undefined, hospital.doc.id]);
    expect([standsFor(hospital, billList(ash)), standsFor(later, billList(ash))].map((b) => b.doc.id)).toEqual([hospital.doc.id, hospital.doc.id]);
  });

  it('says what is paid and left, what is not seen yet, and the next payment', () => {
    expect(planText(hospital.plan!, '2026-10-02')).toBe('On a payment plan · $60.00 of $130.00 paid · $70.00 left · next $30.00 about Oct 15, 2026');
    expect(planText(hospital.plan!, TODAY)).toBe('On a payment plan · $60.00 of $130.00 paid · $70.00 left · no payment seen yet for about Oct 15, 2026, about Nov 15, 2026 · next $10.00 about Dec 15, 2026');
  });

  it('takes a payment due today as the next one', () => {
    const state = planState(hospital.plan!, '2026-12-15');
    expect([state.next?.due, state.unseen.map((d) => d.due)]).toEqual(['2026-12-15', ['2026-10-15', '2026-11-15']]);
  });

  it('missed a payment only where medrec says so, and one pending is neither missed nor next', () => {
    const [plan] = plannedBills(bea, eventsOf(BEA), TODAY);
    expect([plan!.missed.map((d) => d.due), plan!.missedCents, plan!.unseen, plan!.next]).toEqual([['2026-10-10'], 2000, [], undefined]);
    expect(planText(plan!.plan, TODAY)).toBe('On a payment plan · $20.00 of $60.00 paid · $40.00 left · $20.00 of it pending · missed about Oct 10, 2026');
  });

  it('has a receipt and the card’s charge of one payment, the second not counted', () => {
    expect(hospital.payments.map((p) => [p.from, !!p.again, !!p.apart])).toEqual([
      ['card', true, false],
      ['receipt', false, false],
      ['card', false, false],
    ]);
    expect(paymentText(hospital.payments[0]!, true)).toBe('$30.00, card charge Aug 15, 2026, the same payment as another here');
  });

  it('never reads the plan’s card digits', () => {
    expect(JSON.stringify([hospital.plan, bea.bills!.states.size && plannedBills(bea, [], TODAY)[0]!.plan])).not.toContain('4321');
  });

  it('lists missed payments first', () => {
    expect(plannedBills(ash, eventsOf(ASH), TODAY).map((p) => p.bill.doc.id)).toEqual([dental.doc.id, hospital.doc.id]);
  });
});

describe('on a shared screen', () => {
  const events = sharedEvents(store.household, (id) => store.index(id), TODAY).filter((x) => x.person.id === ASH);

  it('a private bill’s plan is not shown', () => {
    const all = plannedBills(ash, events, TODAY);
    expect(all.find((p) => p.bill.doc.id === dental.doc.id)!.private).toBe('household');
    expect(sharedPlans(ash, all, TODAY).map((p) => p.bill.doc.id)).toEqual([hospital.doc.id]);
  });

  it('what a private charge paid counts as not paid, and is not named', async () => {
    const own = new Store(folderOf(planFiles()));
    await own.load();
    const idx = own.index(ASH)!;
    const charge = idx.bills!.cards.find((c) => c.on === '2026-09-16')!.card;
    if (idx.privacy?.kind === 'known') idx.privacy.cards!.set(charge, 'household');
    const bill = billList(idx).find((b) => b.doc.id === hospital.doc.id)!;
    const [shown] = forShared(idx, [{ bill }]);
    expect([shown!.bill.plan!.paid.amount, shown!.bill.plan!.left.amount]).toEqual(['30.00', '100.00']);
    expect(shown!.bill.plan!.schedule[1]!.paid).toBeUndefined();
    expect(JSON.stringify([shown!.bill.plan, shown!.bill.payments])).not.toContain('2026-09-16');
    expect(JSON.stringify(shown!.bill.payments)).not.toContain(charge);
  });
});

describe('bills.json', () => {
  it('whose plan does not read is refused, as the bill would be called unpaid', () => {
    const bad = raw();
    bad.bills[hospital.doc.id]!.plan = { id: 'o_x' };
    expect(() => parseBills(bad, ASH)).toThrow('a payment plan in it does not read.');
  });

  it('with a plan paid in full has its bill paid', () => {
    const done = raw();
    const plan = done.bills[hospital.doc.id]!.plan as Record<string, unknown>;
    Object.assign(plan, { complete: true, left: '0.00', paid_total: '130.00' });
    Object.assign(done.bills[hospital.doc.id]!, { settled: true, left: '0.00' });
    const idx = { ...ash, bills: parseBills(done, ASH) };
    expect(plannedBills(idx, eventsOf(ASH), TODAY).map((p) => p.bill.doc.id)).toEqual([dental.doc.id]);
    expect(planText(billList(idx).find((b) => b.doc.id === hospital.doc.id)!.plan!, TODAY)).toBe('Payment plan paid in full');
  });

  it('that names a plan on a bill it does not have leaves the bill open', () => {
    const lost = raw();
    lost.bills[later.doc.id]!.plan_on = 'd_gone';
    const idx = { ...ash, bills: parseBills(lost, ASH) };
    expect(openList(idx).map((b) => b.doc.id)).toContain(later.doc.id);
  });
});
