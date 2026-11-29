// What medrec says of a person's medicines (`medicines.json`,
// `medrec-medicines/v1`, 0.9.18 and later): each medicine line with its
// prescriptions and fills, what medrec works out from them (`derived`), and
// how a fill changed from the one before. A field a source does not give is
// absent, and the app reads nothing it does not find.
import { FolderError, isObject } from './parse';
import { asMoney, type Money } from './records';
import type { Json } from './types';

export const MEDICINES_SCHEMA = 'medrec-medicines/v1';

export interface MedrecPrescription {
  record: string;
  date?: string;
  prescriber?: string;
  dosage?: string;
  refillsAllowed?: number;
  valid?: { start?: string; end?: string };
  /** The fills it counts, oldest first. */
  fills: string[];
  refillsUsed?: number;
  refillsLeft?: number;
}

export interface MedrecFill {
  record: string;
  date?: string;
  pharmacy?: string;
  product?: string;
  ndc?: string;
  quantity?: { value: number; unit?: string };
  daysSupply?: number;
  refill?: boolean;
  /** From a claim's CARIN indicator only. */
  brand?: 'brand' | 'generic';
  paid?: Money;
  /** Where `paid` comes from: the dispense, or the claim the fill is joined from. */
  paidOf?: 'dispense' | 'claim';
  planPaid?: Money;
  plan?: string;
  prescription?: string;
  /** A fill only a claim tells of: `record` and `claim` are the claim's id. */
  fromClaim?: true;
  claim?: string;
}

export interface MedrecDerived {
  runsOut?: string;
  nextRefill?: string;
  /** How many days before it runs out: 7, or 3 for a supply under 30 days. */
  nextRefillDays?: number;
  /** By calendar year, one entry per currency: the sum and how many fills it sums. */
  paidByYear: Map<string, { paid: Money; fills: number }[]>;
  gaps: { after: string; before: string; runsOut?: string; next?: string; days: number }[];
}

export interface MedrecChange {
  after: string;
  before: string;
  date?: string;
  what: 'product' | 'dose';
  from?: string;
  to?: string;
  brand?: { from?: string; to?: string };
}

export interface MedrecMedicine {
  line: string;
  name: string;
  /** The line's records that are no fill. */
  records: string[];
  prescriptions: MedrecPrescription[];
  fills: MedrecFill[];
  derived: MedrecDerived;
  /** The same without the private fills: what a screen of the whole household uses. */
  open: MedrecDerived;
  changes: MedrecChange[];
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const count = (v: unknown): number | undefined => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : undefined);
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const texts = (v: unknown): string[] => list(v).flatMap((x) => (text(x) ? [x as string] : []));
const money = (v: unknown): Money | undefined => (isObject(v) ? asMoney(v as Json) : undefined);
const RULE_DAYS: Record<string, number> = { runs_out_less_7: 7, runs_out_less_3: 3 };

function prescription(v: unknown): MedrecPrescription[] {
  const record = isObject(v) ? text(v.record) : undefined;
  if (!isObject(v) || !record) return [];
  const [date, prescriber, dosage] = [text(v.date), text(v.prescriber), text(v.dosage)];
  const [allowed, used, left] = [count(v.refills_allowed), count(v.refills_used), count(v.refills_left)];
  const valid = isObject(v.valid) ? { ...(text(v.valid.start) ? { start: text(v.valid.start) } : {}), ...(text(v.valid.end) ? { end: text(v.valid.end) } : {}) } : undefined;
  return [
    {
      record,
      ...(date ? { date } : {}),
      ...(prescriber ? { prescriber } : {}),
      ...(dosage ? { dosage } : {}),
      ...(allowed !== undefined ? { refillsAllowed: allowed } : {}),
      ...(valid && (valid.start || valid.end) ? { valid } : {}),
      fills: texts(v.fills),
      ...(used !== undefined ? { refillsUsed: used } : {}),
      ...(left !== undefined ? { refillsLeft: left } : {}),
    },
  ];
}

function fill(v: unknown): MedrecFill[] {
  const record = isObject(v) ? text(v.record) : undefined;
  if (!isObject(v) || !record) return [];
  const [date, pharmacy, product, ndc, plan, prescription, claim] = [text(v.date), text(v.pharmacy), text(v.product), text(v.ndc), text(v.plan), text(v.prescription), text(v.claim)];
  const q = isObject(v.quantity) && typeof v.quantity.value === 'number' ? { value: v.quantity.value, ...(text(v.quantity.unit) ? { unit: text(v.quantity.unit) } : {}) } : undefined;
  const days = count(v.days_supply);
  const [paid, planPaid] = [money(v.paid), money(v.plan_paid)];
  const paidOf = v.paid_of === 'dispense' || v.paid_of === 'claim' ? v.paid_of : undefined;
  const brand = v.brand === 'brand' || v.brand === 'generic' ? v.brand : undefined;
  return [
    {
      record,
      ...(date ? { date } : {}),
      ...(pharmacy ? { pharmacy } : {}),
      ...(product ? { product } : {}),
      ...(ndc ? { ndc } : {}),
      ...(q ? { quantity: q } : {}),
      ...(days !== undefined ? { daysSupply: days } : {}),
      ...(typeof v.refill === 'boolean' ? { refill: v.refill } : {}),
      ...(brand ? { brand } : {}),
      // What the person paid is never 0 for unknown, so an amount without its source is still theirs.
      ...(paid ? { paid, ...(paidOf ? { paidOf } : {}) } : {}),
      ...(planPaid ? { planPaid } : {}),
      ...(plan ? { plan } : {}),
      ...(prescription ? { prescription } : {}),
      ...(v.from_claim === true ? { fromClaim: true as const } : {}),
      ...(claim ? { claim } : {}),
    },
  ];
}

function derived(v: unknown): MedrecDerived {
  const d = isObject(v) ? v : {};
  const [runsOut, nextRefill] = [text(d.runs_out), text(d.next_refill)];
  const days = text(d.next_refill_rule) ? RULE_DAYS[d.next_refill_rule as string] : undefined;
  const paidByYear = new Map<string, { paid: Money; fills: number }[]>();
  if (isObject(d.paid_by_year))
    for (const [year, xs] of Object.entries(d.paid_by_year)) {
      if (!/^\d{4}$/.test(year)) continue;
      const sums = list(xs).flatMap((x) => {
        const paid = money(x);
        const fills = isObject(x) ? count(x.fills) : undefined;
        return paid && fills !== undefined ? [{ paid, fills }] : [];
      });
      if (sums.length) paidByYear.set(year, sums);
    }
  const gaps = list(d.gaps).flatMap((g) => {
    if (!isObject(g) || !text(g.after) || !text(g.before) || count(g.days) === undefined) return [];
    const [runs, next] = [text(g.runs_out), text(g.next)];
    return [{ after: text(g.after)!, before: text(g.before)!, ...(runs ? { runsOut: runs } : {}), ...(next ? { next } : {}), days: count(g.days)! }];
  });
  return { ...(runsOut ? { runsOut } : {}), ...(nextRefill ? { nextRefill, ...(days ? { nextRefillDays: days } : {}) } : {}), paidByYear, gaps };
}

function change(v: unknown): MedrecChange[] {
  if (!isObject(v) || !text(v.after) || !text(v.before) || (v.what !== 'product' && v.what !== 'dose')) return [];
  const [date, from, to] = [text(v.date), text(v.from), text(v.to)];
  const brand = isObject(v.brand) ? { ...(text(v.brand.from) ? { from: text(v.brand.from) } : {}), ...(text(v.brand.to) ? { to: text(v.brand.to) } : {}) } : undefined;
  return [{ after: text(v.after)!, before: text(v.before)!, ...(date ? { date } : {}), what: v.what, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(brand && (brand.from || brand.to) ? { brand } : {}) }];
}

function medicine(v: unknown): MedrecMedicine[] {
  const [line, name] = isObject(v) ? [text(v.line), text(v.name)] : [];
  if (!isObject(v) || !line || !name) return [];
  const d = isObject(v.derived) ? v.derived : {};
  const all = derived(d);
  return [
    {
      line,
      name,
      records: texts(v.records),
      prescriptions: list(v.prescriptions).flatMap(prescription),
      fills: list(v.fills).flatMap(fill),
      derived: all,
      // Without `open`, no fill is private: it equals the rest.
      open: isObject(d.open) ? derived(d.open) : all,
      changes: list(v.changes).flatMap(change),
    },
  ];
}

/** medicines.json, for this person. A file of another schema or person is refused whole. */
export function parseMedicines(raw: unknown, person: string): MedrecMedicine[] {
  if (!isObject(raw) || raw.schema !== MEDICINES_SCHEMA) throw new FolderError('malformed', 'it is not medrec’s medicines file.');
  if (raw.person !== person) throw new FolderError('malformed', 'it is for someone else.');
  return list(raw.medicines).flatMap(medicine);
}
