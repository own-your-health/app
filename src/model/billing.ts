// Bills and claims. What is open is what medrec says is left of each bill, and
// without its list what the newest statement of each account asks, the way a
// bill reads it. Each insurer claim is put beside the bill for it: a statement
// from the same provider after the date of service, preferring one whose
// amount is the claim's share. Money stays in whole cents, never floats.
// A source's own bill (an Invoice, medrec 0.9.15 and later) is a bill too, by
// its record: the statements it lists are its papers, not bills of their own.

import type { BillConflict, BillPlan, BillState, Payment } from './bills';
import { claimAmounts, type ClaimAmounts, type ClaimPart, claimProvider, isPharmacyClaim } from './claims';
import { providerKey, sameProvider } from './providers';
import { asMoney, fromCents, isWithdrawn, sortByDateDesc, str, toCents, type Money } from './records';
import type { Json, MedDocument, MedRecord, PersonIndex } from './types';
import { isObject } from './parse';

// ---- Bills ----

export interface Bill {
  /** The bill's paper; for a source's bill, a stand-in by its record id that its first statement gives a file to, where it lists one. */
  doc: MedDocument;
  /** A source's own bill (0.9.15 and later): its record, its statements and the source's word on it. */
  source?: {
    record?: MedRecord;
    papers: MedDocument[];
    status?: string;
    /** Payments the household marked on it or a statement it lists, which medrec keeps apart (`marked_on_source`): the source's own records say what is paid. */
    marked: Payment[];
  };
  provider?: string;
  /** The statement date, else the document's. */
  date?: string;
  amount?: Money;
  due?: string;
  account?: string;
  /** What was paid on it: receipts, and payments the household marked. */
  payments: BillPayment[];
  /** The receipts that can be for it whose amounts did not read, oldest first, when no payment is known. */
  unread: MedDocument[];
  /** What is left to pay of its amount; none once it is settled, or when it gives no amount. */
  left?: Money;
  /** Nothing is left to pay. */
  settled: boolean;
  /** The later statement from the same biller that stands for it. */
  replacedBy?: string;
  /** The payment plan it is on (0.12.0 and later): it is in no list of what is unpaid. */
  plan?: BillPlan;
  /** The bill whose plan pays this one too. */
  planOn?: string;
  /** What medrec says of it; without it, the receipts say what is paid. */
  medrec?: BillState;
  /** Its amount was inferred, the invoice's only amount: said wherever the amount is. */
  inferred?: true;
  /** What was paid is what another visit's claim says you owe, so it may not be for its own visit. */
  conflict?: BillConflict;
}

/** What is said beside an amount medrec inferred. */
export const INFERRED = 'inferred: the invoice’s only amount';

/** Whether a paper's amount due was inferred (medrec 0.9.13 and later): `amount_due_from` says where from, and a value this app does not know says so too. */
export const inferredDue = (d: MedDocument): boolean => d.statement?.amount_due_from !== undefined && d.statement.amount_due_from !== null;

export interface BillPayment extends Payment {
  receipt?: MedDocument;
}

/** The days after a bill in which medrec takes a receipt as one for it. */
const RECEIPT_DAYS = 120;

/** The day a receipt says it was paid, else its own. */
export const receiptDay = (receipt: MedDocument): string | undefined => receipt.statement?.paid_on ?? receipt.date;

/** The bills a receipt can be for, by medrec's rule: from its provider, or for its account where both give one, and dated in the RECEIPT_DAYS before it. */
function couldPay(receipt: MedDocument, bills: Bill[]): Bill[] {
  const [on, account] = [receiptDay(receipt), receipt.statement?.account];
  if (!on) return [];
  const since = addDays(on, -RECEIPT_DAYS);
  return bills.filter((b) => !!b.date && b.date <= on && b.date >= since && (account && b.account ? account === b.account : sameProvider(receipt.organization, b.provider)));
}

const currencyOf = (m: Money) => m.currency ?? 'USD';

/** The bill a receipt's amount pays, by medrec's rule: the only one that asks just that, else the only one it can be for. */
function paidBill(receipt: MedDocument, bills: Bill[]): Bill | undefined {
  const paid = receipt.statement!.amount_paid!;
  const could = couldPay(receipt, bills);
  const equal = could.filter((b) => b.amount && toCents(b.amount) === toCents(paid) && currencyOf(b.amount) === currencyOf(paid));
  return equal.length === 1 ? equal[0] : could.length === 1 ? could[0] : undefined;
}

/**
 * Every bill, newest first. A copy medrec found to be the same statement as
 * another (a scan and the portal's PDF) is left out for the one it copies.
 * medrec's list alone says what was paid and whether a bill is settled.
 * Without it, what the receipts' amounts come to does, by medrec's rule for
 * which bill a receipt pays. A receipt whose amount did not read settles
 * nothing either way: the bills it can be for name it, until a payment is
 * known.
 */
export function billList(index: PersonIndex): Bill[] {
  const docs = new Map(index.documents.map((d) => [d.id, d]));
  const all = [...(index.bills?.states ?? [])].filter(([, state]) => state.source);
  // A statement a source's bill lists, or a copy of one, is that bill's paper. A cancelled one is no bill, nor are the papers it alone lists.
  const listed = new Set(all.flatMap(([, state]) => state.source!.papers));
  const sources = all.filter(([, state]) => !cancelled(state));
  const own = (d: MedDocument) => !listed.has(d.id) && !(d.same_statement_as && listed.has(d.same_statement_as));
  const receipts = index.documents.filter((d) => d.doc_type === 'receipt').sort((a, b) => (receiptDay(a) ?? '').localeCompare(receiptDay(b) ?? '') || a.id.localeCompare(b.id));
  const bills = sortByDateDesc(
    index.documents
      .filter((d) => d.doc_type === 'bill' && !(d.same_statement_as && docs.has(d.same_statement_as)) && own(d))
      .map((doc): Bill => {
        const bill: Bill = { doc, provider: doc.organization, date: doc.statement?.statement_date ?? doc.date, amount: doc.statement?.amount_due, due: doc.statement?.due_date, account: doc.statement?.account, payments: [], unread: [], settled: false, ...(inferredDue(doc) ? { inferred: true } : {}) };
        const medrec = index.bills?.states.get(doc.id);
        if (!medrec) return bill;
        const payments = medrec.payments.map((p) => ({ ...p, ...(p.document && docs.has(p.document) ? { receipt: docs.get(p.document)! } : {}) }));
        return { ...bill, medrec, payments, settled: medrec.settled, left: medrec.left, ...(medrec.replacedBy && docs.has(medrec.replacedBy) ? { replacedBy: medrec.replacedBy } : {}), ...(medrec.inferred ? { inferred: true } : {}), ...(medrec.conflict ? { conflict: medrec.conflict } : {}) };
      })
      .concat(sources.map(([id, state]) => sourceBill(index, docs, id, state))),
  );
  const read = receipts.filter((r) => toCents(r.statement?.amount_paid) !== undefined);
  const unread = receipts.filter((r) => !read.includes(r));
  const newest = new Map<string, string>();
  const planned = new Set(bills.flatMap((b) => (b.medrec?.plan ? [b.doc.id] : [])));
  return bills.map((listed) => {
    const b = withPlan(listed, planned);
    const known = b.medrec ? b : paidBy(b, read.filter((r) => paidBill(r, bills) === listed));
    const out: Bill = known.settled ? { ...known, left: undefined } : { ...known, unread: known.payments.length ? [] : unread.filter((r) => couldPay(r, bills).includes(listed)) };
    // Without medrec's list, the newest statement of a provider and account stands for the earlier ones.
    if (b.medrec || !b.amount || !b.provider) return out;
    const k = `${providerKey(b.provider)}|${b.account ?? ''}`;
    const by = newest.get(k);
    if (by === undefined) newest.set(k, b.doc.id);
    return by === undefined ? out : { ...out, replacedBy: by };
  });
}

/**
 * A bill with its plan, or the bill whose plan pays it. medrec also has a
 * later statement replace the bill a plan is on; the plan's bill is the one to
 * go by, so neither stands for the other.
 */
function withPlan(b: Bill, planned: ReadonlySet<string>): Bill {
  const { plan, planOn } = b.medrec ?? {};
  const on = planOn && planned.has(planOn) ? planOn : undefined;
  return plan || on ? { ...b, replacedBy: undefined, ...(plan ? { plan } : { planOn: on }) } : b;
}

/**
 * A source's bill as bills.json has it. What it asked is what medrec 0.9.16
 * says it asks in all, else what it says the person is responsible for, else
 * what it still owes plus what it says was paid, else plus what payments'
 * records say they paid of it: its own amount due is net of the payments it knows.
 */
function sourceBill(index: PersonIndex, docs: Map<string, MedDocument>, id: string, medrec: BillState): Bill {
  const src = medrec.source!;
  const record = index.records.find((r) => r.id === id && r.kind === 'bill');
  const papers = src.papers.flatMap((p) => (docs.has(p) ? [docs.get(p)!] : []));
  const paper = papers[0];
  const currency = src.amountDue ? currencyOf(src.amountDue) : 'USD';
  // As medrec 0.9.16 adds it back: the bill's own patient_paid, else only what payments say they paid of it by their own records.
  const ownPaid = toCents(asMoney(record?.fields.patient_paid));
  const paid = ownPaid ?? medrec.payments.reduce((t, p) => t + (p.apart || p.again || p.from !== 'payment' || !p.record ? 0 : namedCents(index, p.record, id)), 0);
  const owes = toCents(src.amountDue);
  const responsible = asMoney(record?.fields.patient_responsibility);
  // What medrec 0.9.16 and later say it asks in all, else the same rule as theirs.
  const inAll = index.bills?.calls.find((c) => c.document === id && c.askedInAll)?.askedInAll;
  const amount = inAll ? inAll : responsible && toCents(responsible) !== undefined ? fromCents(toCents(responsible)!, responsible.currency ?? currency) : owes !== undefined ? fromCents(owes + paid, currency) : undefined;
  const [date, provider, account] = [src.date ?? record?.date, src.organization ?? str(record?.fields.provider), str(record?.fields.account) ?? paper?.statement?.account];
  const doc: MedDocument = {
    id,
    path: paper?.path ?? '',
    sha256: '',
    md5: '',
    size: 0,
    media_type: paper?.media_type ?? '',
    doc_type: 'bill',
    title: src.title ?? record?.display ?? 'Bill',
    ...(date ? { date } : {}),
    ...(provider ? { organization: provider } : {}),
    filed_at: paper?.filed_at ?? '',
    statement: { ...(amount ? { amount_due: amount } : {}), ...(paper?.statement?.statement_date ? { statement_date: paper.statement.statement_date } : {}), ...(paper?.statement?.due_date ? { due_date: paper.statement.due_date } : {}), ...(account ? { account } : {}) },
    provenance: (record?.provenance?.[0] ?? paper?.provenance) as MedDocument['provenance'],
  };
  const payments = medrec.payments.map((p): BillPayment => ({ ...p, ...(p.document && docs.has(p.document) ? { receipt: docs.get(p.document)! } : {}) }));
  return {
    doc,
    source: { ...(record ? { record } : {}), papers, ...(src.status ? { status: src.status } : {}), marked: markedOn(index, id, src.papers) },
    ...(provider ? { provider } : {}),
    ...(date ? { date } : {}),
    ...(amount ? { amount } : {}),
    ...(paper?.statement?.due_date ? { due: paper.statement.due_date } : {}),
    ...(account ? { account } : {}),
    payments,
    unread: [],
    settled: medrec.settled,
    ...(medrec.left ? { left: medrec.left } : {}),
    medrec,
    ...(medrec.conflict ? { conflict: medrec.conflict } : {}),
  };
}

/**
 * What a source's payment record says it paid of a bill: each part of it
 * (`detail`) that names the bill, by its amount, or the payment's own when it
 * has that one part and no amount there. bills.json also puts on a bill a
 * payment that only equals what is owed, the same way (0.9.16); such a payment
 * names no bill, and is not counted here. From 0.9.17 bills.json says how
 * each was matched (`by`), and only those its detail names count.
 */
function namedCents(index: PersonIndex, payment: string, bill: string): number {
  // medrec 0.9.17 and later say how each application was matched: only those by the payment's own detail count.
  const told = index.bills?.payments.find((p) => p.record === payment)?.applied.filter((a) => a.bill === bill && a.by) ?? [];
  if (told.length) return told.filter((a) => a.by === 'detail').reduce((t, a) => t + (toCents(a.amount) ?? 0), 0);
  const r = index.records.find((x) => x.id === payment && x.kind === 'payment');
  const parts = Array.isArray(r?.fields.detail) ? r.fields.detail.flatMap((d) => (isObject(d) ? [d] : [])) : [];
  return parts
    .filter((d) => d.bill === bill)
    .reduce((t, d) => t + (toCents(asMoney(d.amount as Json)) ?? (parts.length === 1 ? (toCents(asMoney(r!.fields.amount)) ?? 0) : 0)), 0);
}

/** The household's marks medrec kept apart on a source's bill, by the bill or a statement it lists, or a copy of one. */
export function markedOn(index: PersonIndex, id: string, papers: readonly string[]): Payment[] {
  const own = new Set([id, ...papers, ...index.documents.filter((d) => d.same_statement_as && papers.includes(d.same_statement_as)).map((d) => d.id)]);
  return (index.bills?.markedOnSource ?? []).filter((m) => (m.bill && own.has(m.bill)) || (m.document && own.has(m.document))).map((m) => m.payment);
}

/** A source's bill by its record id, cancelled or not, for its own page and its statements'. */
export function portalBill(index: PersonIndex, id: string): Bill | undefined {
  const state = index.bills?.states.get(id);
  const planned = new Set([...(index.bills?.states ?? [])].flatMap(([of, s]) => (s.plan ? [of] : [])));
  return state?.source ? withPlan(sourceBill(index, new Map(index.documents.map((d) => [d.id, d])), id, state), planned) : undefined;
}

/** The source's bill that lists a paper, or the statement it copies. */
export function portalBillOf(index: PersonIndex, d: MedDocument): Bill | undefined {
  const ids = new Set([d.id, ...(d.same_statement_as ? [d.same_statement_as] : [])]);
  // A live bill before a cancelled one that lists the same statement.
  const listing = [...(index.bills?.states ?? [])].filter(([, s]) => s.source?.papers.some((p) => ids.has(p)));
  const found = listing.find(([, s]) => !cancelled(s)) ?? listing[0];
  return found ? portalBill(index, found[0]) : undefined;
}

/** Whether a source says it cancelled its bill (FHIR Invoice status). */
export const cancelled = (state: BillState): boolean => state.source?.status === 'cancelled';

/** A bill with the receipts that pay it, as medrec would list them. */
function paidBy(b: Bill, receipts: MedDocument[]): Bill {
  const payments = receipts.map((r): BillPayment => {
    const amount = r.statement!.amount_paid!;
    const on = receiptDay(r);
    return { from: 'receipt', document: r.id, receipt: r, ...(on ? { on } : {}), amount, ...(b.amount && currencyOf(amount) !== currencyOf(b.amount) ? { apart: true } : {}) };
  });
  const due = toCents(b.amount);
  if (due === undefined) return { ...b, payments };
  const rest = Math.max(0, due - payments.reduce((t, p) => t + (p.apart ? 0 : toCents(p.amount)!), 0));
  return { ...b, payments, settled: rest === 0, left: fromCents(rest, currencyOf(b.amount!)) };
}

/** The statement that stands for a bill now: the one whose plan pays it, else the last of those that replace it. */
export function standsFor(bill: Bill, bills: Bill[]): Bill {
  if (bill.planOn) return bills.find((b) => b.doc.id === bill.planOn) ?? bill;
  let at = bill;
  for (let n = 0; at.replacedBy && n < bills.length; n++) {
    const next = bills.find((b) => b.doc.id === at.replacedBy);
    if (!next) break;
    at = next;
  }
  return at.planOn ? (bills.find((b) => b.doc.id === at.planOn) ?? at) : at;
}

/** The bills with something left to pay, soonest due first. One a payment plan pays is not among them: plannedBills (plans.ts) has the plans. */
export function openList(index: PersonIndex): Bill[] {
  return billList(index)
    .filter((b) => !b.replacedBy && !b.plan && !b.planOn && (toCents(b.left) ?? 0) > 0 && (b.medrec || b.provider))
    .sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999') || (a.provider ?? '').localeCompare(b.provider ?? ''));
}

// ---- Claims ----

export interface BillMatch {
  bill: Bill;
  /** `amount`: the statement's amount is the claim's share. `next`: the provider's next statement after the service. */
  how: 'amount' | 'next';
}

export interface Claim extends ClaimAmounts {
  record: MedRecord;
  /** The date of service: the billable period's start, else the record's date. */
  service?: string;
  provider?: string;
  insurer?: string;
  /** Where your share comes from, when the claim says: deductible, copay, coinsurance, not covered. */
  parts: ClaimPart[];
  /** The bill for this claim, when your share is more than nothing. */
  bill?: BillMatch;
}

/** How long after a visit its bill can come. */
export const BILL_WINDOW_DAYS = 120;

function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day.slice(0, 10)}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Every claim, newest first, each with the bill for it, and the bills no
 * claim accounts for. A claim's bill is a statement from the same provider
 * dated within BILL_WINDOW_DAYS after the service: the one whose amount is
 * the claim's share if there is one, else the first.
 */
export function claimsWithBills(index: PersonIndex): { claims: Claim[]; otherBills: Bill[] } {
  const bills = billList(index).filter((b) => b.date);
  const used = new Set<string>();
  const claims = index.records
    .filter((r) => r.kind === 'claim' && !isWithdrawn(r))
    .map((record): Claim => {
      const period = record.fields.billable_period;
      const start = period && typeof period === 'object' && !Array.isArray(period) ? str(period.start) : undefined;
      return { record, service: (start ?? record.date)?.slice(0, 10), provider: claimProvider(record), insurer: str(record.fields.insurer), ...claimAmounts(record) };
    })
    .sort((a, b) => (b.service ?? '').localeCompare(a.service ?? ''));
  for (const c of claims) {
    const share = toCents(c.yourShare);
    // A fill's share is paid to the pharmacy, not billed by a statement.
    if (!share || share <= 0 || !c.service || isPharmacyClaim(c.record)) continue;
    const until = addDays(c.service, BILL_WINDOW_DAYS);
    const candidates = bills.filter((b) => sameProvider(b.provider, c.provider) && b.date! >= c.service! && b.date! <= until).sort((a, b) => a.date!.localeCompare(b.date!));
    const exact = candidates.find((b) => toCents(b.amount) === share);
    const bill = exact ?? candidates[0];
    if (bill) {
      c.bill = { bill, how: exact ? 'amount' : 'next' };
      used.add(bill.doc.id);
    }
  }
  return { claims, otherBills: billList(index).filter((b) => !used.has(b.doc.id)) };
}
