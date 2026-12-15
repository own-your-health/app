// What medrec says of each bill: what was paid against it and what is left,
// whether it is settled, and what is worth a call
// (views/<person id>/bills.json, `medrec-bills/v1`, medrec 0.9.1 and later).
// A payment is a receipt's, the household's own mark, or (0.9.15 and later)
// a source's payment record. A source's own bills (FHIR Invoice, 0.9.15 and
// later) are keyed by their record id, and its payments are listed with what
// each paid. A bill on a payment plan (0.12.0 and later) has the plan's
// payments and what paid each. Without a file that reads and matches the folder, the receipts
// alone say what is paid.

import { FolderError, isObject } from './parse';
import { toCents, type Money } from './records';

export interface Payment {
  /** A receipt in the folder, a mark the household made, a payment a source gives (0.9.15 and later), or a card charge that paid a plan (0.12.0 and later). */
  from: 'receipt' | 'household' | 'payment' | 'card';
  /** The household's mark, by which it can be undone. */
  id?: string;
  /** The receipt. */
  document?: string;
  /** The source's payment record. */
  record?: string;
  /** The card charge. */
  card?: string;
  on?: string;
  amount?: Money;
  /** It tells of a payment another row has already (0.12.0 and later), so it is not counted again. */
  again?: true;
  /** In another currency than the bill's: listed, and not taken off what is left. */
  apart?: boolean;
}

/** One payment of a plan: the day it falls due, and what paid it. */
export interface PlanDue {
  due: string;
  amount: Money;
  /** medrec worked the day out, so it is only about that day. */
  about?: true;
  paid?: Payment;
  /** A charge known only from a card alert. */
  pending?: Payment;
  /** The card was read whole around the day and shows no charge. A past day with none of these is only not seen yet. */
  missed?: true;
}

/** A payment plan on a bill (0.12.0 and later). The card it is charged to is never read. */
export interface BillPlan {
  id: string;
  total: Money;
  paid: Money;
  left: Money;
  complete: boolean;
  /** How many payments were missed. */
  missed: number;
  /** The paper that says its terms. */
  agreement?: string;
  schedule: PlanDue[];
}

export interface BillState {
  payments: Payment[];
  /** What is left of the amount due; undefined when the bill gives none. */
  left?: Money;
  settled: boolean;
  /** A later statement from the same biller, whose balance includes this one's. */
  replacedBy?: string;
  /** The claim it bills, as medrec matched it, and that claim's share. */
  claim?: string;
  owed?: Money;
  /** It charges for what no insurer is billed for, whatever that is: no claim is to come. */
  selfPay?: true;
  /** Its amount due was inferred, not labelled (0.9.13 and later). */
  inferred?: true;
  /** What was paid on it is what another visit's claim says you owe (0.9.13 and later). */
  conflict?: BillConflict;
  /** A source's own bill (0.9.15 and later): what bills.json says of it, which its record has too. */
  source?: SourceBill;
  /** The payment plan it is on (0.12.0 and later). */
  plan?: BillPlan;
  /** The bill whose plan pays this one too (0.12.0 and later): the two are never added up. */
  planOn?: string;
}

/** A source's bill as bills.json lists it (0.9.15 and later). */
export interface SourceBill {
  /** Its record. */
  record: string;
  organization?: string;
  title?: string;
  /** The first day it was for. */
  date?: string;
  /** The source's own word: issued, balanced, cancelled… */
  status?: string;
  /** What it says is still owed, net of the payments it knows. */
  amountDue?: Money;
  /** The statements that name it, which are its papers, not bills of their own. */
  papers: string[];
  /** The visit medrec put it in. */
  event?: string;
}

/**
 * A bill medrec put in its visit by its date alone, whose payment is the share
 * of one claim of another visit (`paid_equals_another_claim`). It is still
 * paid, if `settled` says so; only which visit it is for is in doubt. A reason
 * this app does not know is a conflict all the same.
 */
export interface BillConflict {
  reason: string;
  claim?: string;
  event?: string;
}

/** A bill none of whose papers stands: entered in error, all of them. */
export interface BillInError {
  document: string;
  /** The payments the household marked on it. */
  marked: number;
}

const REASONS = ['asks_more', 'asks_less', 'no_claim', 'desk_copay', 'paid_more', 'subscription_and_share'] as const;
export type CallReason = (typeof REASONS)[number];

/**
 * A bill, or for `desk_copay` a receipt, that asks something other than the
 * claims say. From 0.9.15 a source's payment can be one too: `desk_copay`,
 * `paid_more` (it paid a visit more than its claims' share) and
 * `subscription_and_share` (a claim's share in a period a subscription paid
 * for), each with `payment` in place of a bill.
 */
export interface BillCall {
  reason: CallReason;
  /** The bill, receipt or source's payment it is about, by id. */
  document: string;
  /** It is a source's payment record. */
  payment?: true;
  claim?: string;
  event?: string;
  asked?: Money;
  /** A source's bill (0.9.16 and later): what it asks before payments, which medrec sets beside the claim; `asked` is what is still due. */
  askedInAll?: Money;
  owed?: Money;
}

/** What a source's payment paid (0.9.15 and later): a bill, a visit's claims, or a visit at the desk. */
export interface Applied {
  bill?: string;
  visit?: string;
  claims: string[];
  event?: string;
  amount?: Money;
  /** How medrec matched it (0.9.17 and later): the payment's own detail names it, it equals what was owed or paid, or it is the only visit of its provider that day; a card charge (0.9.20 and later) by `card`, and what paid a plan (0.12.0 and later) by `card` or `plan`. */
  by?: 'detail' | 'equal' | 'day' | 'card' | 'plan';
  /** The payment plan it paid (0.12.0 and later), on `bill`. */
  plan?: string;
  /** A card charge's (0.9.20 and later): it equals the visit's share, one claim's, or a plan's payment. */
  equals?: 'share' | 'claim' | 'plan';
  /** A card charge known only from a card alert: it meets no claim yet. */
  pending?: true;
}

/** A card charge medrec keeps as evidence of what was paid at a visit (`cards`, 0.9.20 and later). */
export interface CardCharge {
  /** Its id, `c_…`: what private.json names it by. */
  card: string;
  /** The shop. */
  provider?: string;
  on?: string;
  amount?: Money;
  /** The visits of its shop whose window holds its day: those its privacy follows. */
  events: string[];
  /** What it paid: at most one visit, or one claim of it. */
  applied: Applied[];
  /** The source's own payment it is: it pays nothing more. */
  sameAs?: string;
  /** It fits more than one visit or claim, or another person's visits too, so it pays none. */
  conflict?: true;
  otherPerson?: true;
  pending?: true;
  /** The card's last four digits, for its person's own pages only. */
  last4?: string;
}

/** A card charge that fits more than one visit or claim, or another person's visits too, and so paid none (`card_conflict`). */
export interface CardCall {
  card: string;
  /** The visits it fits; none when another person's fit too. */
  events: string[];
  otherPerson?: true;
  asked?: Money;
}

/** A payment a source gives (0.9.15 and later). */
export interface SourcePayment {
  record: string;
  provider?: string;
  on?: string;
  amount?: Money;
  applied: Applied[];
  /** A refund and the payment it refunds: neither pays anything. */
  refunded?: true;
  /** A refund of no payment there. */
  refund?: true;
  /** A subscription: it pays for a period, not a visit or a bill. */
  selfPaid?: true;
}

/** A subscription a source's payment paid for: no claim is met by it (0.9.15 and later). */
export interface SelfPaid {
  payment: string;
  provider?: string;
  period?: { start?: string; end?: string };
  amount?: Money;
}

/** A visit's shares from one provider that no bill or desk payment has met (`not_billed`). */
export interface NotBilled {
  event: string;
  provider?: string;
  claims: string[];
  /** What is left of the shares, after what was paid toward them. */
  owed?: Money;
  /** What was paid toward them, less than their share (0.9.15 and later). */
  paidToward?: Money;
  /** Where that came from: a receipt, a source's payment, or (0.9.20 and later) a card charge. */
  paidFrom: { from: 'receipt' | 'payment' | 'card'; id: string }[];
  fill?: true;
}

/** A payment the household marked on a paper that a source's bill lists, which medrec keeps and does not apply (0.9.15 and later). */
export interface MarkedOnSource {
  payment: Payment;
  document?: string;
  bill?: string;
}

export interface MedrecBills {
  /** By the bill's document; a copy of a statement is under the first. */
  states: Map<string, BillState>;
  /** None of a settled bill, whatever medrec lists: before 0.9.6 it lists one no claim backs. */
  calls: BillCall[];
  /** The bills entered in error, which are in no list or total (medrec 0.9.9 and later). */
  errors: BillInError[];
  /** The household's marks could not be read, so no payment it marked is here. */
  marksUnreadable: boolean;
  /** A source's payments (0.9.15 and later); none before. */
  payments: SourcePayment[];
  /** Subscriptions a source's payments paid for (0.9.15 and later). */
  selfPaid: SelfPaid[];
  /** Card charges kept as evidence of what was paid (0.9.20 and later); none before. */
  cards: CardCharge[];
  /** Card charges that paid none, being fit by more than one visit or claim (0.9.20 and later). */
  cardCalls: CardCall[];
  /** Shares no bill or desk payment has met, by visit and provider. */
  notBilled: NotBilled[];
  /** Payments marked on a paper a source's bill now lists, not applied (0.9.15 and later). */
  markedOnSource: MarkedOnSource[];
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

function moneyOf(amount: unknown, currency: unknown): Money | undefined {
  const m = text(amount) ? { amount: text(amount)!, currency: text(currency) ?? 'USD' } : undefined;
  return m && toCents(m) !== undefined ? m : undefined;
}

/** A payment; of a bill in `currency`, one not counted is in another, or tells of a payment that is. */
function payment(v: unknown, currency?: string): Payment {
  if (!isObject(v) || (v.from !== 'receipt' && v.from !== 'household' && v.from !== 'payment' && v.from !== 'card')) throw new FolderError('malformed', 'a payment in it does not read.');
  const [id, document, record, card, on, amount] = [text(v.id), text(v.document), text(v.record), text(v.card), text(v.on), moneyOf(v.amount, v.currency)];
  const uncounted = v.counted !== false ? {} : currency !== undefined && (text(v.currency) ?? 'USD') === currency ? { again: true as const } : { apart: true };
  return { from: v.from, ...(id ? { id } : {}), ...(document ? { document } : {}), ...(record ? { record } : {}), ...(card ? { card } : {}), ...(on ? { on } : {}), ...(amount ? { amount } : {}), ...uncounted };
}

const texts = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap((x) => (text(x) ? [x as string] : [])) : []);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** A bill's plan, absent when it has none. One that does not read is refused: without it the bill would be called unpaid. */
function planOf(v: unknown): BillPlan | undefined {
  if (v === undefined || v === null) return undefined;
  const bad = () => new FolderError('malformed', 'a payment plan in it does not read.');
  if (!isObject(v) || !Array.isArray(v.schedule)) throw bad();
  const [id, total, paid, left, agreement] = [text(v.id), moneyOf(v.total, v.currency), moneyOf(v.paid_total, v.currency), moneyOf(v.left, v.currency), text(v.agreement)];
  if (!id || !total || !paid || !left || typeof v.missed !== 'number') throw bad();
  const schedule = v.schedule.map((r): PlanDue => {
    const [due, amount] = isObject(r) ? [text(r.due), moneyOf(r.amount, v.currency)] : [];
    if (!isObject(r) || !due || !amount) throw bad();
    return { due, amount, ...(r.derived === true ? { about: true } : {}), ...(isObject(r.paid) ? { paid: payment(r.paid) } : {}), ...(isObject(r.pending) ? { pending: payment(r.pending) } : {}), ...(r.missed === true ? { missed: true } : {}) };
  });
  return { id, total, paid, left, complete: v.complete === true, missed: v.missed, ...(agreement ? { agreement } : {}), schedule };
}

/** A source's bill's own fields, where the row has `record`. */
function sourceOf(v: Record<string, unknown>): SourceBill | undefined {
  const record = text(v.record);
  if (!record) return undefined;
  const [organization, title, date, status, amountDue, event] = [text(v.organization), text(v.title), text(v.date), text(v.status), moneyOf(v.amount_due, v.currency), text(v.event)];
  return { record, ...(organization ? { organization } : {}), ...(title ? { title } : {}), ...(date ? { date } : {}), ...(status ? { status } : {}), ...(amountDue ? { amountDue } : {}), papers: texts(v.papers), ...(event ? { event } : {}) };
}

function state(v: unknown): BillState {
  if (!isObject(v) || typeof v.settled !== 'boolean' || !Array.isArray(v.paid)) throw new FolderError('malformed', 'a bill in it does not read.');
  const [left, claim, owed, replacedBy] = [moneyOf(v.left, v.currency), text(v.claim), moneyOf(v.claim_you_owe, v.currency), text(v.superseded_by)];
  const [conflict, source, plan, planOn] = [conflictOf(v.conflict), sourceOf(v), planOf(v.plan), text(v.plan_on)];
  const currency = text(v.currency) ?? 'USD';
  return { ...(source ? { source } : {}), ...(plan ? { plan } : {}), ...(planOn && !plan ? { planOn } : {}), payments: v.paid.map((p) => payment(p, currency)), settled: v.settled, ...(left ? { left } : {}), ...(claim ? { claim } : {}), ...(owed ? { owed } : {}), ...(replacedBy ? { replacedBy } : {}), ...(text(v.self_pay) && !claim ? { selfPay: true } : {}), ...(v.amount_due_from !== undefined && v.amount_due_from !== null ? { inferred: true } : {}), ...(conflict ? { conflict } : {}) };
}

/** A bill's `conflict`: absent or null where there is none, and any other value one, with what of it reads. */
function conflictOf(v: unknown): BillConflict | undefined {
  if (v === undefined || v === null) return undefined;
  const [reason, claim, event] = isObject(v) ? [text(v.reason), text(v.claim), text(v.event)] : [];
  return { reason: reason ?? 'unknown', ...(claim ? { claim } : {}), ...(event ? { event } : {}) };
}

/** A person's bills.json. Refused when it is not one, is a newer format, or is another person's. */
export function parseBills(raw: unknown, person: string): MedrecBills {
  if (!isObject(raw) || typeof raw.schema !== 'string' || !raw.schema.startsWith('medrec-bills/')) throw new FolderError('malformed', 'it is not medrec’s list of bills.');
  if (raw.schema !== 'medrec-bills/v1') throw new FolderError('newer_format', 'it is written by a newer medrec. Update the app.');
  if (raw.person !== person) throw new FolderError('malformed', 'it is another person’s.');
  if (!isObject(raw.bills) || !Array.isArray(raw.worth_a_call)) throw new FolderError('malformed', 'a list in it is missing.');
  const states = new Map(Object.entries(raw.bills).map(([id, v]) => [id, state(v)]));
  const calls = raw.worth_a_call.flatMap((v): BillCall[] => {
    const [reason, bill, paid] = isObject(v) ? [REASONS.find((r) => r === v.reason), text(v.bill), text(v.payment)] : [];
    const document = bill ?? paid;
    // A reason of a later medrec's is none this app has words for.
    if (!isObject(v) || !reason || !document || states.get(document)?.settled) return [];
    const [asked, inAll, owed, claim, event] = [moneyOf(v.asked, v.currency), moneyOf(v.asked_in_all, v.currency), moneyOf(v.owed, v.currency), text(v.claim), text(v.event)];
    return [{ reason, document, ...(!bill ? { payment: true as const } : {}), ...(claim ? { claim } : {}), ...(event ? { event } : {}), ...(asked ? { asked } : {}), ...(inAll ? { askedInAll: inAll } : {}), ...(owed ? { owed } : {}) }];
  });
  const payments = list(raw.payments).flatMap((v): SourcePayment[] => {
    const record = isObject(v) ? text(v.record) : undefined;
    if (!isObject(v) || !record) return [];
    const [provider, on, amount] = [text(v.provider), text(v.on), moneyOf(v.amount, v.currency)];
    const applied = list(v.applied).flatMap((a): Applied[] => {
      if (!isObject(a)) return [];
      const [bill, visit, event, paid] = [text(a.bill), text(a.visit), text(a.event), moneyOf(a.amount, v.currency)];
      return [appliedOf(a, bill, visit, event, paid)];
    });
    return [{ record, ...(provider ? { provider } : {}), ...(on ? { on } : {}), ...(amount ? { amount } : {}), applied, ...(v.refunded === true ? { refunded: true as const } : {}), ...(v.refund === true ? { refund: true as const } : {}), ...(v.self_paid === true ? { selfPaid: true as const } : {}) }];
  });
  const cards = list(raw.cards).flatMap((v): CardCharge[] => {
    const card = isObject(v) ? text(v.card) : undefined;
    if (!isObject(v) || !card) return [];
    const [provider, on, amount, sameAs] = [text(v.provider), text(v.on), moneyOf(v.amount, v.currency), text(v.same_as)];
    const last4 = isObject(v.evidence) && typeof v.evidence.card_last4 === 'string' && /^\d{4}$/.test(v.evidence.card_last4) ? v.evidence.card_last4 : undefined;
    const paid = list(v.applied).flatMap((a): Applied[] => (isObject(a) ? [appliedOf(a, text(a.bill), undefined, text(a.event), moneyOf(a.amount, v.currency))] : []));
    return [{ card, ...(provider ? { provider } : {}), ...(on ? { on } : {}), ...(amount ? { amount } : {}), events: texts(v.events), applied: paid, ...(sameAs ? { sameAs } : {}), ...(v.conflict === true ? { conflict: true as const } : {}), ...(v.other_person === true ? { otherPerson: true as const } : {}), ...(v.pending === true ? { pending: true as const } : {}), ...(last4 ? { last4 } : {}) }];
  });
  const cardCalls = raw.worth_a_call.flatMap((v): CardCall[] => {
    const card = isObject(v) && v.reason === 'card_conflict' ? text(v.card) : undefined;
    if (!isObject(v) || !card) return [];
    const asked = moneyOf(v.asked, v.currency);
    return [{ card, events: texts(v.events), ...(v.other_person === true ? { otherPerson: true as const } : {}), ...(asked ? { asked } : {}) }];
  });
  const selfPaid = list(raw.self_paid).flatMap((v): SelfPaid[] => {
    const paid = isObject(v) ? text(v.payment) : undefined;
    if (!isObject(v) || !paid) return [];
    const [provider, amount, period] = [text(v.provider), moneyOf(v.amount, v.currency), isObject(v.period) ? { ...(text(v.period.start) ? { start: text(v.period.start)! } : {}), ...(text(v.period.end) ? { end: text(v.period.end)! } : {}) } : undefined];
    return [{ payment: paid, ...(provider ? { provider } : {}), ...(period ? { period } : {}), ...(amount ? { amount } : {}) }];
  });
  const notBilled = list(raw.not_billed).flatMap((v): NotBilled[] => {
    const event = isObject(v) ? text(v.event) : undefined;
    if (!isObject(v) || !event) return [];
    const [provider, owed, paidToward] = [text(v.provider), moneyOf(v.you_owe, v.currency), moneyOf(v.paid_total, v.currency)];
    const paidFrom = list(v.paid_from).flatMap((x): NotBilled['paidFrom'] => {
      if (!isObject(x)) return [];
      const id = x.from === 'receipt' ? text(x.document) : x.from === 'payment' ? text(x.record) : x.from === 'card' ? text(x.card) : undefined;
      return id ? [{ from: x.from as 'receipt' | 'payment' | 'card', id }] : [];
    });
    return [{ event, ...(provider ? { provider } : {}), claims: texts(v.claims), ...(owed ? { owed } : {}), ...(paidToward ? { paidToward } : {}), paidFrom, ...(v.fill === true ? { fill: true as const } : {}) }];
  });
  const markedOnSource = list(raw.marked_on_source).flatMap((v): MarkedOnSource[] => {
    if (!isObject(v)) return [];
    try {
      const [document, bill] = [text(v.document), text(v.bill)];
      return [{ payment: payment(v), ...(document ? { document } : {}), ...(bill ? { bill } : {}) }];
    } catch {
      return [];
    }
  });
  const errors = Object.entries(isObject(raw.in_error) ? raw.in_error : {}).flatMap(([document, v]): BillInError[] =>
    isObject(v) && v.as === 'bill' ? [{ document, marked: (Array.isArray(v.not_applied) ? v.not_applied : []).filter((x) => isObject(x) && x.from === 'household').length }] : [],
  );
  return { states, calls, errors, marksUnreadable: raw.marks_unreadable !== undefined && raw.marks_unreadable !== false, payments, selfPaid, cards, cardCalls, notBilled, markedOnSource };
}

/** What one payment or card charge paid, as bills.json gives it. */
function appliedOf(a: Record<string, unknown>, bill: string | undefined, visit: string | undefined, event: string | undefined, paid: Money | undefined): Applied {
  // A way of matching this app does not know is left unsaid, so the payment's record is read instead.
  const by = a.by === 'detail' || a.by === 'equal' || a.by === 'day' || a.by === 'card' || a.by === 'plan' ? a.by : undefined;
  const equals = a.equals === 'share' || a.equals === 'claim' || a.equals === 'plan' ? a.equals : undefined;
  const plan = text(a.plan);
  return { ...(bill ? { bill } : {}), ...(plan ? { plan } : {}), ...(visit ? { visit } : {}), claims: texts(a.claims), ...(event ? { event } : {}), ...(paid ? { amount: paid } : {}), ...(by ? { by } : {}), ...(equals ? { equals } : {}), ...(a.pending === true ? { pending: true as const } : {}) };
}
