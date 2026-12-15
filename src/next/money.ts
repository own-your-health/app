// Bills against what the claims say, for Home and Money.
// A bill with something left to pay is open: to pay, or worth a call when it
// asks something else than its claim says or no claim in these records backs
// it. One with a receipt whose amount did not read may be paid, and one whose
// payment is marked and waits for the Mac is marked; neither is asked for.
// medrec's list says what is left and what is worth a call, when it is here.
// Without it, a provider's newest statement that no receipt's amount
// covers is open, and is put beside what the claims say that provider is owed
// for the visit.

import { billList, openList, receiptDay, type Bill, type BillPayment } from '../model/billing';
import { seesEverything } from '../model/viewer';
import type { BillCall, BillPlan, BillState, Payment, PlanDue } from '../model/bills';
import { sameProvider } from '../model/providers';
import { claimLines, type ClaimLine } from '../model/claims';
import { cardPrivate, inVisit, paperPrivate, recordPrivate, recordsPrivate, sourcePrivate, takenOut } from '../model/private';
import { leftOff } from '../model/parts';
import { formatMoney, fromCents, str, toCents } from '../model/records';
import { marksOn, marksTotal } from '../model/requests';
import type { MedDocument, MedRecord, PendingMark, PersonIndex } from '../model/types';
import { count, dateText } from '../ui/format';
import type { PersonEvent } from './calendar';
import { eventOf, paidAtCounter, type CareEvent } from './event';

export type BillVerdict =
  /** The bill asks what the claims say. */
  | 'matches'
  /** The bill asks something else. */
  | 'differs'
  /** No claim in these records is for it. */
  | 'no_claim'
  /** No claim is to come: no insurer is billed for it. */
  | 'self_pay'
  /** No one claim is for it and medrec does not list it as worth a call: several claims are its visit's, or a later statement repeats an earlier one's balance. */
  | 'unmatched';

export interface OpenBill {
  bill: Bill;
  /** What is left to pay. */
  cents: number;
  /** What the bill asked: all it was due, before any payment. */
  asked: number;
  /** The visit the bill is for, when it was tied to one. */
  event?: PersonEvent;
  /** What the claims say you owe: the claim medrec matched, else the provider's own share, or the visit's when no claim is theirs (a billing company's statement). */
  claimSays?: number;
  /** Whether claimSays is the whole visit's share rather than this provider's. */
  claimSaysVisit: boolean;
  /** The one claim claimSays is of; without one, it is of the visit's. */
  saidBy?: string;
  verdict: BillVerdict;
  /** Past its due date, with something left to pay. */
  overdue: boolean;
  /** The payments marked on it that wait for the Mac. */
  marks: PendingMark[];
  /** Those come to all that is left. */
  marked: boolean;
  /** Why it is private, from the bill or its visit; undefined when it is not. */
  private?: string;
}

/**
 * Why a bill is private: as any paper is, else as its visit is. medrec judged
 * a bill its events hold with that visit, so one it left out, the household
 * took out, and only its visit stays private.
 */
export function billPrivate(idx: PersonIndex, doc: MedDocument, event?: PersonEvent): string | undefined {
  const source = idx.bills?.states.get(doc.id)?.source;
  // A source's bill is an item of private.json by its record id, and private with a statement it lists or its visit.
  if (source) return sourcePrivate(idx, doc.id) ?? event?.private;
  return paperPrivate(idx, doc.id) ?? (event && (inVisit(idx, doc.id) || takenOut(idx, doc.id)) ? undefined : event?.private);
}

/**
 * The visit a bill is in: by medrec's events, and for a source's bill (0.9.15
 * and later) the one bills.json names. The app's events do not hold it: 0.9.17
 * makes it a member of medrec's event, and `fromMedrec` leaves that member to
 * bills.json.
 */
export function billEvent(idx: PersonIndex, events: PersonEvent[], doc: MedDocument): PersonEvent | undefined {
  const source = idx.bills?.states.get(doc.id)?.source;
  return source ? (source.event ? events.find((x) => x.event.id === source.event) : undefined) : events.find((x) => eventOf([x.event], doc.id));
}

/** Those not private, each without its visit where that is. */
function notPrivate<T extends { private?: string; event?: PersonEvent }>(all: T[]): T[] {
  return all.filter((x) => !x.private).map((x) => {
    const shown = { ...x };
    if (x.event?.private) delete shown.event;
    return shown;
  });
}

const paidPrivately = (idx: PersonIndex, p: Payment): boolean => !!((p.card && cardPrivate(idx, p.card)) || (p.record && sourcePrivate(idx, p.record)) || (p.document && paperPrivate(idx, p.document)));

/** A plan as a shared screen has it: what a private payment paid counts as not paid, as medrec's own answers count it. */
function sharedPlan(idx: PersonIndex, plan: BillPlan): BillPlan {
  let off = 0;
  const schedule = plan.schedule.map((d): PlanDue => {
    const { paid, pending, ...rest } = d;
    const hide = !!paid && paidPrivately(idx, paid);
    if (hide) off += toCents(d.amount) ?? 0;
    return { ...rest, ...(paid && !hide ? { paid } : {}), ...(pending && !paidPrivately(idx, pending) ? { pending } : {}) };
  });
  const by = (m: BillPlan['left'], cents: number) => fromCents((toCents(m) ?? 0) + cents, m.currency ?? 'USD');
  return off ? { ...plan, schedule, complete: false, paid: by(plan.paid, -off), left: by(plan.left, off) } : { ...plan, schedule };
}

/** What a shared screen shows of some bills: those not private, without the visit of one whose visit is, or a receipt that is. Open ones by sharedOpen. */
export function forShared<T extends { private?: string; event?: PersonEvent; bill: Bill }>(idx: PersonIndex, bills: T[]): T[] {
  if (seesEverything()) return bills;
  const isPrivate = (receipt: MedDocument) => !!paperPrivate(idx, receipt.id);
  return notPrivate(bills).map((b) => ({
    ...b,
    // A receipt or a portal's payment that is private says only that it paid.
    bill: { ...b.bill, ...(b.bill.plan ? { plan: sharedPlan(idx, b.bill.plan) } : {}), unread: b.bill.unread.filter((r) => !isPrivate(r)), payments: b.bill.payments.map((p) => ((p.receipt && isPrivate(p.receipt)) || (p.from === 'payment' && p.record && sourcePrivate(idx, p.record)) || (p.from === 'card' && p.card && cardPrivate(idx, p.card)) ? { from: p.from } : p)) },
  }));
}

/** Whether a claim of a visit is private: with the visit, or left out of it as a shared screen shows it (asShared). */
const holdsPrivateClaim = (event: PersonEvent | undefined): boolean => !!event && (!!event.private || !!event.event.fewerClaims);

/**
 * The same of open bills, which say nothing of a private claim: neither what
 * it says nor that none backs them. `bills` go by the events as shared
 * screens go by them (sharedEvents).
 */
export function sharedOpen(idx: PersonIndex, bills: OpenBill[]): OpenBill[] {
  if (seesEverything()) return bills;
  const said = bills.map((b): OpenBill => {
    if (b.claimSays === undefined && b.verdict !== 'no_claim') return b;
    if (b.saidBy ? !recordPrivate(idx, b.saidBy) : !holdsPrivateClaim(b.event)) return b;
    const quiet: OpenBill = { ...b, claimSaysVisit: false, verdict: 'unmatched' };
    delete quiet.claimSays;
    delete quiet.saidBy;
    return quiet;
  });
  return forShared(idx, said);
}

/** The same of payments at a visit: each is listed for what the claims say of it alone, so not where a private one says it. */
export const sharedDesk = <T extends { event?: PersonEvent; private?: string }>(paid: T[]): T[] => (seesEverything() ? paid : notPrivate(paid.filter((d) => !holdsPrivateClaim(d.event))));

/** Whether a page may speak of a person's bills: a shared one only of those that are not private. */
export function anyBill(idx: PersonIndex, events: PersonEvent[], shared: boolean): boolean {
  return billList(idx).some((b) => !(shared && billPrivate(idx, b.doc, billEvent(idx, events, b.doc))));
}

/**
 * A visit's bills and receipts: its papers, but for a statement a source's
 * bill lists (that bill's paper, wherever its date put it), and the source's
 * bills bills.json puts in it (0.9.15 and later), by their stand-in.
 */
export function visitPapers(idx: PersonIndex, e: Pick<CareEvent, 'id' | 'papers'>): MedDocument[] {
  const sources = billList(idx).filter((b) => b.source);
  // A cancelled source's bill is in no list, but the papers it lists are still its own.
  const listed = new Set([...(idx.bills?.states.values() ?? [])].flatMap((s) => s.source?.papers ?? []));
  const own = sources.filter((b) => b.medrec?.source?.event === e.id).map((b) => b.doc);
  return [...e.papers.map((p) => p.doc).filter((d) => (d.doc_type === 'bill' || d.doc_type === 'receipt') && !listed.has(d.id) && !(d.same_statement_as && listed.has(d.same_statement_as))), ...own];
}

/** A source's payment toward a visit's claims, or at its desk (0.9.15 and later), with what of it was for this visit. */
export interface VisitPayment {
  id: string;
  record?: MedRecord;
  provider?: string;
  on?: string;
  cents: number;
  /** The claims it paid toward. */
  claims: string[];
  /** A card charge (medrec 0.9.20 and later): the card's last four digits, and whether it is known only from a card alert. */
  card?: { last4?: string; pending?: true };
}

/** The payments a source gives toward a visit: those applied to its claims or to it, not to a bill (a bill's are on the bill). */
export function visitPayments(idx: PersonIndex, e: Pick<CareEvent, 'id' | 'claims'>): VisitPayment[] {
  const claims = new Set(e.claims.map((c) => c.record.id));
  const sources = (idx.bills?.payments ?? []).flatMap((p): VisitPayment[] => {
    if (p.refunded || p.refund) return [];
    const here = p.applied.filter((a) => !a.bill && (a.event === e.id || a.claims.some((c) => claims.has(c))));
    if (!here.length) return [];
    const record = idx.records.find((r) => r.id === p.record);
    return [{ id: p.record, ...(record ? { record } : {}), ...(p.provider ? { provider: p.provider } : {}), ...(p.on ? { on: p.on } : {}), cents: here.reduce((t, a) => t + (toCents(a.amount) ?? 0), 0), claims: [...new Set(here.flatMap((a) => a.claims))] }];
  });
  // A card charge that paid this visit (0.9.20 and later). One that is a source's payment pays nothing more, and one in conflict pays none.
  const cards = (idx.bills?.cards ?? []).flatMap((c): VisitPayment[] => {
    const here = c.applied.filter((a) => a.event === e.id || a.claims.some((x) => claims.has(x)));
    if (!here.length || c.sameAs || c.conflict) return [];
    const pending = c.pending || here.some((a) => a.pending);
    return [{ id: c.card, ...(c.provider ? { provider: c.provider } : {}), ...(c.on ? { on: c.on } : {}), cents: here.reduce((t, a) => t + (toCents(a.amount) ?? 0), 0), claims: [...new Set(here.flatMap((a) => a.claims))], card: { ...(c.last4 ? { last4: c.last4 } : {}), ...(pending ? { pending: true as const } : {}) } }];
  });
  return [...sources, ...cards];
}

/** A card charge that paid no visit, since more than one visit or claim fits it, or another person's visits do too (medrec 0.9.20 and later). */
export interface CardConflict {
  id: string;
  provider: string;
  on?: string;
  cents: number;
  /** The visits it fits; none when another person's fit too, whose visits are not named. */
  events: PersonEvent[];
  otherPerson?: true;
  last4?: string;
  private?: string;
}

/** The card charges worth a call: each fits more than one visit or claim, so medrec counts it toward none. */
export function cardConflicts(idx: PersonIndex, events: PersonEvent[]): CardConflict[] {
  return (idx.bills?.cardCalls ?? []).flatMap((c): CardConflict[] => {
    const charge = idx.bills?.cards.find((x) => x.card === c.card);
    const cents = toCents(c.asked ?? charge?.amount);
    if (cents === undefined) return [];
    const fits = c.events.flatMap((id) => events.filter((x) => x.event.id === id));
    // Private with its charge, or with any visit it fits.
    const area = cardPrivate(idx, c.card) ?? fits.map((x) => x.private).find(Boolean);
    return [{ id: c.card, provider: charge?.provider ?? 'A shop', ...(charge?.on ? { on: charge.on } : {}), cents, events: fits, ...(c.otherPerson ? { otherPerson: true as const } : {}), ...(charge?.last4 ? { last4: charge.last4 } : {}), ...(area ? { private: area } : {}) }];
  });
}

/** Open bills in the order they are listed: overdue first, then by due date. */
export function byDue(a: OpenBill, b: OpenBill): number {
  return Number(b.overdue) - Number(a.overdue) || (a.bill.due ?? '9999').localeCompare(b.bill.due ?? '9999');
}

/** A bill's own id, and those of its copies. */
export const copiesOf = (idx: PersonIndex, bill: Bill): Set<string> => new Set([bill.doc.id, ...idx.documents.filter((d) => d.same_statement_as === bill.doc.id).map((d) => d.id)]);

/** A bill's papers by every id: itself and its copies, and for a portal's bill the statements it lists and their copies. */
export const billPaperIds = (idx: PersonIndex, bill: Bill): Set<string> => {
  const own = [bill.doc.id, ...(bill.source?.papers.map((d) => d.id) ?? [])];
  return new Set([...own, ...idx.documents.filter((d) => d.same_statement_as && own.includes(d.same_statement_as)).map((d) => d.id)]);
};

/**
 * The marks waiting for the Mac on a statement a portal's bill lists, made
 * before medrec read the bill. medrec keeps them apart once filed
 * (`marked_on_source`), so they are not counted while they wait either.
 */
export function apartMarks(idx: PersonIndex, bill: Bill, marks: readonly PendingMark[]): PendingMark[] {
  if (!bill.source) return [];
  const papers = billPaperIds(idx, bill);
  papers.delete(bill.doc.id);
  return marksOn(marks, idx.person, papers);
}

/** The payments marked on a bill, or a copy of it, that wait for the Mac. */
export function billMarks(idx: PersonIndex, bill: Bill, marks: readonly PendingMark[]): PendingMark[] {
  return marksOn(marks, idx.person, copiesOf(idx, bill));
}

/** What of a bill no payment is known or marked for. */
export const unmarkedCents = (bill: Pick<Bill, 'left'>, marks: readonly PendingMark[]): number => Math.max(0, (toCents(bill.left) ?? 0) - marksTotal(marks, bill.left?.currency ?? 'USD'));

/** The person's open bills, overdue first, then by due date. `events` are all of the person's, private ones too; `marks`, every payment that waits for the Mac. */
export function openBills(idx: PersonIndex, events: PersonEvent[], today: string, waiting: readonly PendingMark[] = []): OpenBill[] {
  return openList(idx)
    .map((bill): OpenBill => {
      const asked = toCents(bill.amount) ?? 0;
      const marks = billMarks(idx, bill, waiting);
      const event = billEvent(idx, events, bill.doc);
      const area = billPrivate(idx, bill.doc, event);
      const against = bill.medrec ? medrecSays(idx, bill, bill.medrec, event, asked) : claimsSay(bill, event, asked);
      return {
        bill,
        cents: toCents(bill.left) ?? 0,
        asked,
        ...(event ? { event } : {}),
        ...against,
        overdue: !!bill.due && bill.due < today,
        marks,
        marked: marks.length > 0 && unmarkedCents(bill, marks) === 0,
        ...(area ? { private: area } : {}),
      };
    })
    .sort(byDue);
}

type Against = Pick<OpenBill, 'claimSays' | 'claimSaysVisit' | 'saidBy' | 'verdict'>;

/** A bill against what its visit's claims say, without medrec's list. */
function claimsSay(bill: Bill, event: PersonEvent | undefined, asked: number): Against {
  const own = event?.money.charges.find((c) => sameProvider(c.provider, bill.provider));
  const shares = event?.money.charges.filter((c) => (c.share ?? 0) > 0) ?? [];
  const claimSays = own ? (own.share ?? 0) : shares.length ? shares.reduce((t, c) => t + c.share!, 0) : undefined;
  return { ...(claimSays !== undefined ? { claimSays } : {}), claimSaysVisit: !own && claimSays !== undefined, verdict: claimSays === undefined ? 'no_claim' : claimSays === asked ? 'matches' : 'differs' };
}

/** A bill as medrec's list has it: worth a call for the reason it gives, and otherwise not, whatever else the claims say. */
function medrecSays(idx: PersonIndex, bill: Bill, state: BillState, event: PersonEvent | undefined, asked: number): Against {
  if (state.selfPay) return { claimSaysVisit: false, verdict: 'self_pay' };
  const found = idx.bills?.calls.find((c) => c.document === bill.doc.id);
  // medrec 0.9.15 set a source's bill's amount due, net of what was paid on it, beside its claim; 0.9.16 sets what it asked in all (asked_in_all).
  // Without that, the app judges it by what the bill asked.
  const call = found && state.source && !found.askedInAll && (found.reason === 'asks_more' || found.reason === 'asks_less') && toCents(found.owed) === asked ? undefined : found;
  const owed = toCents(call?.owed ?? state.owed);
  // A claim from another provider is the visit's: the bill is a billing company's.
  // From 0.12.0 a bill of several claims is set beside all of them, with no one claim named.
  const claimSaysVisit = !!event && (!event.money.charges.some((c) => sameProvider(c.provider, bill.provider)) || (!!call && !call.claim && !state.claim));
  const by = { claimSaysVisit, ...(state.claim ? { saidBy: state.claim } : {}) };
  if (call) return owed === undefined ? { claimSaysVisit: false, verdict: 'no_claim' } : { claimSays: owed, ...by, verdict: 'differs' };
  const said: Against = owed === undefined ? claimsSay(bill, event, asked) : { claimSays: owed, ...by, verdict: owed === asked ? 'matches' : 'unmatched' };
  return said.verdict === 'matches' ? said : { claimSaysVisit: false, verdict: 'unmatched' };
}

type Judged = Pick<OpenBill, 'verdict' | 'marked'> & { bill: Pick<Bill, 'unread'> };

/** Whether no insurer is billed for what a bill charges for, as medrec has it. A copy's is its first's. */
export const selfPay = (idx: PersonIndex, d: MedDocument): boolean => !!(idx.bills?.states.get(d.id) ?? idx.bills?.states.get(d.same_statement_as ?? ''))?.selfPay;

/** Whether a bill or receipt can be for a share the claims give: not a bill no insurer is billed for, nor a receipt that paid one. */
export const billsShares = (idx: PersonIndex, d: MedDocument): boolean => (d.doc_type === 'bill' ? !selfPay(idx, d) : ![...(idx.bills?.states.values() ?? [])].some((s) => s.selfPay && s.payments.some((p) => p.document === d.id)));

/** What no claim is set beside a bill for, in words. */
export const NO_CLAIM_EXPECTED = 'No claim expected';

/** Whether a bill may be paid: a receipt that can be for it is here, its amount could not be read, and no payment is known or marked. */
export const mayBePaid = (b: Pick<Judged, 'bill' | 'marked'>): boolean => !b.marked && b.bill.unread.length > 0;

/** Whether a bill is worth a call before it is paid: it asks something other than its claim says, or no claim backs it. */
export const worthACall = (b: Judged): boolean => !b.marked && !mayBePaid(b) && (b.verdict === 'differs' || b.verdict === 'no_claim');

/** Whether a bill is one to pay, with nothing to ask about first. */
export const toPay = (b: Judged): boolean => !b.marked && !mayBePaid(b) && !worthACall(b);

/** "Receipt filed Nov 1, 2026; its amount could not be read". */
export function unreadText(receipts: MedDocument[]): string | undefined {
  const last = receipts[receipts.length - 1];
  if (!last) return undefined;
  const day = dateText(receiptDay(last));
  return receipts.length === 1 ? `Receipt filed ${day}; its amount could not be read` : `${count(receipts.length, 'receipt')} filed, the last ${day}; their amounts could not be read`;
}

/**
 * A payment at a visit above what its claims say you owe, as medrec's list
 * has it: a receipt at the desk, or (0.9.15 and later) a payment a source
 * gives, at the desk or of the visit (`paid_more`).
 */
export interface DeskPayment {
  /** The receipt or the source's payment record, by id. */
  id: string;
  receipt?: MedDocument;
  payment?: MedRecord;
  on?: string;
  provider: string;
  cents: number;
  claimSays: number;
  event?: PersonEvent;
  private?: string;
}

/** The visit a call about a source's payment names, by medrec's event id, else the one holding its claim. */
const callEvent = (events: PersonEvent[], c: BillCall): PersonEvent | undefined => (c.event ? events.find((x) => x.event.id === c.event) : undefined) ?? (c.claim ? events.find((x) => eventOf([x.event], c.claim!)) : undefined);

/** Why a source's payment is private: as its record is, or its visit. */
const paymentPrivate = (idx: PersonIndex, id: string, event?: PersonEvent): string | undefined => sourcePrivate(idx, id) ?? recordPrivate(idx, id) ?? event?.private;

export function deskPayments(idx: PersonIndex, events: PersonEvent[]): DeskPayment[] {
  return (idx.bills?.calls ?? []).flatMap((c): DeskPayment[] => {
    const [cents, claimSays] = [toCents(c.asked), toCents(c.owed)];
    if ((c.reason !== 'desk_copay' && c.reason !== 'paid_more') || cents === undefined || claimSays === undefined) return [];
    if (c.payment) {
      const payment = idx.records.find((r) => r.id === c.document && r.kind === 'payment');
      const event = callEvent(events, c);
      const area = paymentPrivate(idx, c.document, event);
      const [on, provider] = [payment?.date ?? idx.bills?.payments.find((x) => x.record === c.document)?.on, str(payment?.fields.provider) ?? payment?.display];
      return [{ id: c.document, ...(payment ? { payment } : {}), ...(on ? { on } : {}), provider: provider ?? 'A provider', cents, claimSays, ...(event ? { event } : {}), ...(area ? { private: area } : {}) }];
    }
    const receipt = c.reason === 'desk_copay' ? idx.documents.find((d) => d.id === c.document) : undefined;
    if (!receipt) return [];
    const event = events.find((x) => eventOf([x.event], receipt.id));
    const area = billPrivate(idx, receipt, event);
    const on = receiptDay(receipt);
    return [{ id: receipt.id, receipt, ...(on ? { on } : {}), provider: receipt.organization ?? 'A provider', cents, claimSays, ...(event ? { event } : {}), ...(area ? { private: area } : {}) }];
  });
}

/** A claim's share in a period a subscription paid for (0.9.15 and later): the person may have paid for it already. */
export interface SubscriptionShare {
  /** The subscription's payment record, by id. */
  id: string;
  payment?: MedRecord;
  provider: string;
  period?: { start?: string; end?: string };
  /** What the subscription paid. */
  cents: number;
  /** What the claim says you owe. */
  claimSays: number;
  claim?: string;
  event?: PersonEvent;
  private?: string;
}

export function subscriptionShares(idx: PersonIndex, events: PersonEvent[]): SubscriptionShare[] {
  return (idx.bills?.calls ?? []).flatMap((c): SubscriptionShare[] => {
    const [cents, claimSays] = [toCents(c.asked), toCents(c.owed)];
    if (c.reason !== 'subscription_and_share' || cents === undefined || claimSays === undefined) return [];
    const payment = idx.records.find((r) => r.id === c.document && r.kind === 'payment');
    const paid = idx.bills?.selfPaid.find((x) => x.payment === c.document);
    const event = callEvent(events, c);
    const area = paymentPrivate(idx, c.document, event) ?? (c.claim ? recordPrivate(idx, c.claim) : undefined);
    const provider = paid?.provider ?? str(payment?.fields.provider) ?? payment?.display ?? 'A provider';
    return [{ id: c.document, ...(payment ? { payment } : {}), provider, ...(paid?.period ? { period: paid.period } : {}), cents, claimSays, ...(c.claim ? { claim: c.claim } : {}), ...(event ? { event } : {}), ...(area ? { private: area } : {}) }];
  });
}

/** "Marked paid, Nov 20, 2026", or "receipt Nov 20, 2026"; with `amounts`, how much each paid. */
export function paymentText(p: BillPayment, amounts = false): string {
  const on = p.on ? dateText(p.on) : undefined;
  const sum = amounts || p.apart ? formatMoney(p.amount) : undefined;
  const what = p.from === 'household' ? [sum ? `${sum} marked paid` : 'Marked paid', on].filter(Boolean).join(', ') : [sum, `${p.from === 'payment' ? 'payment' : p.from === 'card' ? 'card charge' : 'receipt'}${on ? ` ${on}` : ''}`].filter(Boolean).join(', ');
  return `${what}${p.from === 'receipt' && !p.amount && amounts ? ', amount not read' : ''}${p.apart ? ', in another currency' : ''}${p.again ? ', the same payment as another here' : ''}`;
}

/** How a bill with nothing left was paid: "paid, receipt Apr 20, 2025", "Marked paid, Nov 20, 2026". */
export function paidText(b: Pick<Bill, 'payments'>): string {
  const text = b.payments.map((p) => paymentText(p, b.payments.length > 1)).join(', ');
  return !text ? 'nothing to pay' : b.payments.some((p) => p.from !== 'household') ? `paid, ${text}` : text;
}

/** What a past due bill is called while no payment, or only a part, is on file. */
export const overdueLabel = (b: OpenBill, unpaid = !b.bill.payments.length): string => (unpaid ? 'No payment on file' : 'Not all paid');
/** What is said beside it: the folder may not show a payment made elsewhere. */
export const PAID_ELSEWHERE = 'unless it was paid elsewhere';

/** What a bill that is only partly paid says of it: "$20.00 of $53.68 paid". */
export function partText(b: Pick<OpenBill, 'asked' | 'cents'>): string | undefined {
  return b.cents < b.asked ? `${formatMoney(fromCents(b.asked - b.cents))} of ${formatMoney(fromCents(b.asked))} paid` : undefined;
}

/** A share the claims say you owe a provider for a visit, with no bill or receipt from them in the folder yet. */
export interface Unbilled {
  event: PersonEvent;
  provider: string;
  /** What is left of the share. */
  cents: number;
  /** What a source's payments paid toward it, less than the share (0.9.15 and later). */
  paid?: number;
  private?: string;
}

/** What a source's payments applied to these claims, in cents (0.9.15 and later), and why one of them is private. */
export function paidToward(idx: PersonIndex, claims: string[]): { cents: number; private?: string } {
  const ids = new Set(claims);
  // A refund, and a payment with its refund, pay nothing.
  const paying = (idx.bills?.payments ?? []).filter((p) => !p.refunded && !p.refund && p.applied.some((a) => a.claims.some((c) => ids.has(c))));
  // A card charge toward them (0.9.20 and later) is private with its visit, or held back when no visit judges it.
  const cards = (idx.bills?.cards ?? []).filter((c) => !c.sameAs && !c.conflict && c.applied.some((a) => a.claims.some((x) => ids.has(x))));
  const area = paying.map((p) => sourcePrivate(idx, p.record) ?? recordPrivate(idx, p.record)).find(Boolean) ?? cards.map((c) => cardPrivate(idx, c.card)).find(Boolean);
  // What bills.json's not_billed says was paid toward these claims comes first, every row of them (one per visit and provider name);
  // the app sums the payments only toward claims no row covers.
  const rows = idx.bills?.notBilled.filter((n) => n.claims.some((c) => ids.has(c))) ?? [];
  const covered = new Set(rows.flatMap((n) => n.claims));
  const said = rows.reduce((t, n) => t + (toCents(n.paidToward) ?? 0), 0);
  // A pending card charge meets no claim until a settled one replaces it.
  const applied = [...paying.flatMap((p) => p.applied), ...cards.flatMap((c) => (c.pending ? [] : c.applied.filter((a) => !a.pending)))];
  const rest = applied.filter((a) => a.claims.some((c) => ids.has(c)) && !a.claims.some((c) => covered.has(c))).reduce((t, a) => t + (toCents(a.amount) ?? 0), 0);
  const cents = said + rest;
  return { cents, ...(area ? { private: area } : {}) };
}

/**
 * The shares no paper accounts for yet, newest visit first. A pharmacy takes
 * its share at the counter, so a fill has none. A bill in the visit from a
 * provider with no claim of its own (a billing company) accounts for all of
 * the visit's shares, as does a receipt from the provider on or after it. A
 * bill no insurer is billed for, or a receipt that paid one, accounts for none,
 * whoever sent it. On a shared screen a private paper accounts for none: a
 * share it left out would say that there is one.
 */
export function unbilledShares(idx: PersonIndex, events: PersonEvent[], shared = false): Unbilled[] {
  const counts = (d: MedDocument) => billsShares(idx, d) && !(shared && paperPrivate(idx, d.id));
  const receipts = idx.documents.filter((d) => d.doc_type === 'receipt' && counts(d));
  return events.flatMap((x): Unbilled[] => {
    const e = x.event;
    if (paidAtCounter(e)) return [];
    // A source's bill counts as a paper of its visit: on a shared screen, only one not private.
    const papers = visitPapers(idx, e).filter((d) => (idx.bills?.states.get(d.id)?.source ? !(shared && billPrivate(idx, d)) : counts(d)));
    if (papers.some((d) => d.doc_type === 'bill' && !x.money.charges.some((c) => sameProvider(c.provider, d.organization)))) return [];
    return x.money.charges
      .filter((c) => (c.share ?? 0) > 0)
      .filter((c) => !papers.some((d) => sameProvider(c.provider, d.organization)))
      .filter((c) => !receipts.some((r) => sameProvider(c.provider, r.organization) && !!r.date && r.date >= e.start))
      .flatMap((c): Unbilled[] => {
        // A payment of at least the share meets it; less is paid toward it. One private keeps the share off a shared screen, which would else ask it again.
        const toward = paidToward(idx, c.claims.map((r) => r.id));
        const paid = toward.cents;
        const area = x.private ?? recordsPrivate(idx, c.claims.map((r) => r.id)) ?? toward.private;
        if (paid >= c.share!) return [];
        return [{ event: x, provider: c.provider, cents: c.share! - paid, ...(paid > 0 ? { paid } : {}), ...(area ? { private: area } : {}) }];
      });
  });
}

/** A bill with nothing left to pay: by its receipts, or the household's marks. */
export interface PaidBill {
  bill: Bill;
  cents?: number;
  event?: PersonEvent;
  private?: string;
}

/** Bills that are paid, newest first. One that asked for nothing is not. `doubt` lists instead those whose payment matches another visit's claim (inDoubt). */
export function paidBills(idx: PersonIndex, events: PersonEvent[], doubt = false): PaidBill[] {
  return billList(idx)
    .filter((b) => b.settled && b.payments.length && !!b.conflict === doubt)
    .map((bill): PaidBill => {
      const event = billEvent(idx, events, bill.doc);
      const area = billPrivate(idx, bill.doc, event);
      const cents = toCents(bill.amount);
      return { bill, ...(cents !== undefined ? { cents } : {}), ...(event ? { event } : {}), ...(area ? { private: area } : {}) };
    });
}

/** Whether a bill is paid but its payment matches what another visit's claim says you owe, so its own visit is not settled by it. */
export const inDoubt = (b: Pick<Bill, 'settled' | 'conflict'>): boolean => b.settled && !!b.conflict;

/** Whether what was paid on a bill, all of it or a part, matches what another visit's claim says you owe: said wherever its payments are. */
export const disputed = (b: Pick<Bill, 'conflict' | 'payments'>): boolean => !!b.conflict && b.payments.length > 0;

/** Worth a call's split of the open bills that don't match their claims. */
export interface CallsSummary<T> {
  /** Bills that ask more than the claims say, or that no claim backs: the ones to call about. */
  asksMore: T[];
  /** Bills that ask less than the claims say: worth a look. */
  asksLess: T[];
  /** How much more than the claims say the bills ask, in all. */
  overCents: number;
  /** Bills no claim backs; their amounts are not in overCents. */
  unbacked: number;
  providers: number;
}

/** How much of what is left is more than the claims say. */
export const overAsked = (b: OpenBill): number => Math.min(b.cents, Math.max(0, b.asked - (b.claimSays ?? b.asked)));

/** Splits the open bills that don't match their claims; `bill` reads the OpenBill from an item (a person's, say). */
export function callsSummary<T>(items: T[], bill: (x: T) => OpenBill): CallsSummary<T> {
  const asksMore = items.filter((x) => {
    const b = bill(x);
    return worthACall(b) && (b.verdict === 'no_claim' || b.asked > b.claimSays!);
  });
  const asksLess = items.filter((x) => {
    const b = bill(x);
    return worthACall(b) && b.verdict === 'differs' && b.asked < b.claimSays!;
  });
  return {
    asksMore,
    asksLess,
    overCents: asksMore.reduce((t, x) => t + overAsked(bill(x)), 0),
    unbacked: asksMore.filter((x) => bill(x).verdict === 'no_claim').length,
    providers: new Set(asksMore.map((x) => bill(x).bill.provider)).size,
  };
}

/** A line a claim's totals leave out: the plan replaced it or wrote it off, so none of it is owed. */
export interface Explained {
  event: PersonEvent;
  claim: MedRecord;
  provider?: string;
  insurer: string;
  line: Readonly<ClaimLine>;
  /** What the claims say you owe that provider for the visit, in all. */
  share?: number;
  private?: string;
  /** A line of a claim's own that shared screens leave out (private.json `parts`), on its person's own. */
  notShared?: true;
}

/** How far back Worth a call explains what the plan changed. */
export const EXPLAINED_DAYS = 365;

/** The left-out lines of visits from the last EXPLAINED_DAYS, newest visit first. */
export function explainedLines(idx: PersonIndex, events: PersonEvent[], today: string): Explained[] {
  const since = new Date(Date.parse(`${today}T00:00:00Z`) - EXPLAINED_DAYS * 86_400_000).toISOString().slice(0, 10);
  return events
    .filter((x) => x.event.start >= since)
    .flatMap((x) =>
      x.event.claims.flatMap((c) =>
        claimLines(c.record)
          .filter((l) => !l.counted)
          .map((line): Explained => {
            const share = x.money.charges.find((ch) => sameProvider(ch.provider, c.provider))?.share;
            const area = x.private ?? recordPrivate(idx, c.record.id);
            return {
              event: x,
              claim: c.record,
              ...(c.provider ? { provider: c.provider } : {}),
              insurer: str(c.record.fields.insurer) ?? 'The plan',
              line,
              ...(share !== undefined ? { share } : {}),
              ...(area ? { private: area } : {}),
              ...(!area && leftOff(idx, c.record, 'lines', line.at) ? { notShared: true as const } : {}),
            };
          }),
      ),
    );
}
