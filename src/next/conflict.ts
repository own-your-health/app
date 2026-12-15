// A bill whose payment matches what another visit's claim says you owe
// (medrec 0.9.13's `conflict`). medrec put the bill in its visit by its date
// alone; what was paid is that other claim's share. The bill is still paid, if
// medrec says so, so nothing asks for it again; only which visit it is for is
// in doubt. Its own visit is not settled by it, and every place that says it
// was paid says the same sentence. A shared screen names the other visit only
// when neither it nor its claim is private, and by what is left of it once
// its private parts are taken out, as every shared screen names a visit.

import type { Bill } from '../model/billing';
import { seesEverything } from '../model/viewer';
import { recordPrivate } from '../model/private';
import { formatMoney, fromCents, toCents } from '../model/records';
import type { Household, PersonIndex } from '../model/types';
import { link } from '../ui/components';
import { h } from '../ui/dom';
import { eventOf, eventPrivate, sharedForm, type CareEvent } from './event';
import { eventRoute, eventWhen, headline } from './eventView';
import { personEvents } from './load';

/** What the payments known on a bill come to, in its own currency; undefined when none of them reads. */
function paidCents(bill: Bill): number | undefined {
  const known = bill.payments.filter((p) => !p.apart && !p.again && toCents(p.amount) !== undefined);
  return known.length ? known.reduce((t, p) => t + toCents(p.amount)!, 0) : undefined;
}

/** "Paid $40.00." of a bill in doubt; where no amount reads (or a shared screen holds back a private receipt's), "Paid." of a settled one and "Partly paid." of one still open. */
const paidWords = (bill: Bill): string => {
  const cents = paidCents(bill);
  if (cents === undefined) return bill.settled ? 'Paid.' : 'Partly paid.';
  return `Paid ${formatMoney(fromCents(cents, bill.left?.currency ?? bill.amount?.currency ?? 'USD'))}.`;
};

/** The visit a bill's payment matches, when it is in these records and may be named here: on a shared screen as such screens show it, without its private parts. */
export function otherVisit(idx: PersonIndex, household: Household, today: string, bill: Bill, shared: boolean): CareEvent | undefined {
  const c = bill.conflict;
  if (!c?.event) return undefined;
  const e = eventOf(personEvents(idx, household, today), c.event);
  if (!e || (shared && !seesEverything() && (eventPrivate(e, idx) || (c.claim && recordPrivate(idx, c.claim))))) return undefined;
  return shared ? sharedForm(e) : e;
}

/** How the other visit is named: "a checkup, Sep 3, 2026". */
const visitName = (e: CareEvent): string => `${headline(e).title}, ${eventWhen(e)}`;

/** The sentence, as text, for a row: "Paid $40.00. That matches what you owed for another visit (Checkup, Sep 3, 2026), so it may not be for this one." */
export function conflictText(bill: Bill, other?: CareEvent): string {
  return `${paidWords(bill)} That matches what you owed for another visit${other ? ` (${visitName(other)})` : ''}, so it may not be for this one.`;
}

/** The sentence with the other visit as a link, for a page. */
export function conflictNote(person: string, bill: Bill, other?: CareEvent): HTMLElement {
  return h('p', { class: 'bill-conflict' }, `${paidWords(bill)} That matches what you owed for `, other ? link(eventRoute(person, other.id), `another visit, ${visitName(other)}`) : 'another visit', ', so it may not be for this one.');
}
