// Payment plans (medrec 0.12.0 and later): a bill the household agreed to pay
// month by month. One with no payment missed is in no list of what is unpaid
// or past due, and in no total; one with a missed payment is worth a call, for
// what was missed and not the whole bill. Only a day medrec calls missed is:
// a past one with nothing seen may be paid and not read yet.

import { billList, type Bill } from '../model/billing';
import type { BillPlan, PlanDue } from '../model/bills';
import { formatMoney, fromCents, toCents } from '../model/records';
import type { PersonIndex } from '../model/types';
import { seesEverything } from '../model/viewer';
import { dateText } from '../ui/format';
import type { PersonEvent } from './calendar';
import { billEvent, billPrivate, forShared } from './money';

/** Where a plan stands on a day. */
export interface PlanState {
  /** The payments medrec says were missed. */
  missed: PlanDue[];
  missedCents: number;
  /** Past payments none was seen for yet. */
  unseen: PlanDue[];
  /** The first from today on with none paid or pending. */
  next?: PlanDue;
}

export function planState(plan: BillPlan, today: string): PlanState {
  const open = plan.schedule.filter((d) => !d.paid && !d.pending);
  const missed = open.filter((d) => d.missed);
  const next = open.find((d) => !d.missed && d.due >= today);
  return { missed, missedCents: missed.reduce((t, d) => t + (toCents(d.amount) ?? 0), 0), unseen: open.filter((d) => !d.missed && d.due < today), ...(next ? { next } : {}) };
}

/** "Feb 15, 2024", or "about Mar 15, 2024" of a day medrec worked out. */
export const dueText = (d: PlanDue): string => `${d.about ? 'about ' : ''}${dateText(d.due)}`;

const days = (of: PlanDue[]): string => of.map(dueText).join(', ');

/** "On a payment plan · $60.00 of $100.00 paid · $40.00 left · next $10.00 on May 15, 2024". */
export function planText(plan: BillPlan, today: string): string {
  if (plan.complete) return 'Payment plan paid in full';
  const { missed, unseen, next } = planState(plan, today);
  const pending = plan.schedule.filter((d) => d.pending && !d.paid).reduce((t, d) => t + (toCents(d.amount) ?? 0), 0);
  return [
    'On a payment plan',
    `${formatMoney(plan.paid)} of ${formatMoney(plan.total)} paid`,
    `${formatMoney(plan.left)} left`,
    pending ? `${formatMoney(fromCents(pending, plan.left.currency))} of it pending` : null,
    missed.length ? `missed ${days(missed)}` : null,
    unseen.length ? `no payment seen yet for ${days(unseen)}` : null,
    next ? `next ${formatMoney(next.amount)} ${next.about ? '' : 'on '}${dueText(next)}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** What a bill another bill's plan pays says of it. */
export const ON_OTHER_PLAN = 'paid by the payment plan on another bill';

export interface PlannedBill extends PlanState {
  bill: Bill;
  plan: BillPlan;
  event?: PersonEvent;
  private?: string;
}

/** The person's bills on a plan not yet paid in full, those with a missed payment first, then by the next payment. */
export function plannedBills(idx: PersonIndex, events: PersonEvent[], today: string): PlannedBill[] {
  const soonest = (p: PlannedBill) => p.missed[0]?.due ?? p.next?.due ?? '9999';
  return billList(idx)
    .flatMap((bill): PlannedBill[] => {
      if (!bill.plan || bill.settled) return [];
      const event = billEvent(idx, events, bill.doc);
      const area = billPrivate(idx, bill.doc, event);
      return [{ bill, plan: bill.plan, ...planState(bill.plan, today), ...(event ? { event } : {}), ...(area ? { private: area } : {}) }];
    })
    .sort((a, b) => Number(b.missed.length > 0) - Number(a.missed.length > 0) || soonest(a).localeCompare(soonest(b)));
}

/** What a shared screen shows of some plans: those of bills not private, with no private payment or visit named. */
export function sharedPlans(idx: PersonIndex, all: PlannedBill[], today: string): PlannedBill[] {
  if (seesEverything()) return all;
  return forShared(idx, all).map((p) => {
    const plan = p.bill.plan ?? p.plan;
    return { bill: p.bill, plan, ...planState(plan, today), ...(p.event ? { event: p.event } : {}) };
  });
}
