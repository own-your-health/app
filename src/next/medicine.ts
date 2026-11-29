// One medicine, as its own page shows it: what it is and who prescribed it,
// whether it is taken, its refills, when it runs out, what it cost this year,
// its fills, and how its dose and product changed.
//
// medrec 0.9.18 and later say all of that in medicines.json, the dates and
// sums it works out among them (`derived`); the app works none of them out.
// Without that file the records say the rest: the medicine, its dose, who
// prescribed it, and its fills.
import { isFill, isGiven, medicineList, recordsOf, type MedicineItem } from '../model/lists';
import type { MedrecChange, MedrecDerived, MedrecFill, MedrecMedicine, MedrecPrescription } from '../model/medicines';
import { recordsPrivate } from '../model/private';
import { formatMoney, str, type Money } from '../model/records';
import type { MedRecord, PersonIndex } from '../model/types';

export interface MedicineFill {
  /** The fill's record: a pharmacy's dispense, or the claim that alone tells of it. */
  id: string;
  date?: string;
  pharmacy?: string;
  /** What was handed over, where it is not the medicine's own name. */
  product?: string;
  /** "30 tablets". */
  quantity?: string;
  daysSupply?: number;
  paid?: Money;
  /** The amount is the claim's member share, the fill not saying it. */
  paidFromClaim?: true;
  private?: string;
}

export interface MedicineChange {
  date?: string;
  /** "Filled as Atorvastatin 20 mg tablet, a generic", "Dose changed from 10 mg to 20 mg". */
  text: string;
  /** The fill it changed at. */
  id: string;
}

export interface MedicinePage {
  /** The prescription the page was opened by, where a medicine has several. */
  item: MedicineItem;
  /** Every prescription of the medicine, newest first: one, unless medrec puts several under its name. */
  prescriptions: MedicineItem[];
  /** How many records the medicine has in all, and its newest. */
  records: number;
  newest: string;
  /** The prescription record medrec takes the dose, prescriber, refills and good-until date from: its newest with a fill, else its newest. */
  factsOf?: string;
  /** Whether that prescription has a fill, and whether the dose and prescriber shown are its. */
  factsFilled?: boolean;
  factsDose?: boolean;
  factsPrescriber?: boolean;
  /** The dose shown is that of the newest record of the medicine that gives one, and not the prescription the page was opened by. */
  doseFromNewest?: boolean;
  name: string;
  dosage?: string;
  prescriber?: string;
  /** The record that names who prescribed it, for their page. */
  prescribedBy?: string;
  /** The newest fill's pharmacy, with the record that names it. */
  pharmacy?: { name: string; record: string };
  taking: boolean;
  /** For one no longer taken: the day of its newest record. */
  since?: string;
  refills?: { left: number; allowed: number };
  /** The day the newest prescription can be filled until, and whether that is past. */
  validUntil?: { day: string; past: boolean };
  /** Worked out by medrec from the newest fill. */
  runsOut?: string;
  nextRefill?: string;
  nextRefillDays?: number;
  /** What this calendar year's fills cost, by medrec: one sum per currency, with the fills each sums. */
  paidThisYear?: { paid: Money; fills: number }[];
  fillsThisYear: number;
  fills: MedicineFill[];
  changes: MedicineChange[];
  /** Why refills, payments and dates are not shown: medicines.json was not read, or the views are older than 0.9.18. */
  unsaid?: string;
}

const byDate = (a: MedRecord, b: MedRecord) => (a.date ?? '').localeCompare(b.date ?? '');

const UNITS: Record<string, string> = { TAB: 'tablet', CAP: 'capsule', ML: 'mL', EA: 'each', GM: 'g' };
const plural = (unit: string, n: number) => (n === 1 || /s$/i.test(unit) || unit.includes(' ') || unit === 'mL' || unit === 'g' || unit === 'each' ? unit : `${unit}s`);

/** "30 tablets": a quantity, its unit in words where it is a pharmacy's code. */
export function quantityText(q: { value: number; unit?: string } | undefined): string | undefined {
  if (!q) return undefined;
  const unit = q.unit ? (UNITS[q.unit.toUpperCase()] ?? q.unit) : '';
  return `${q.value}${unit ? ` ${plural(unit, q.value)}` : ''}`;
}

/** The medicine line a record is of: one of its records, prescriptions or fills (or the claim a fill comes from). */
export function lineOf(index: PersonIndex, ids: readonly string[]): MedrecMedicine | undefined {
  const any = new Set(ids);
  return index.medicines?.find((m) => m.records.some((r) => any.has(r)) || m.prescriptions.some((p) => any.has(p.record)) || m.fills.some((f) => any.has(f.record) || (f.claim !== undefined && any.has(f.claim))));
}

function changeText(c: MedrecChange): string {
  if (c.what === 'dose') return c.from && c.to ? `Dose changed from ${c.from} to ${c.to}` : c.to ? `Dose changed to ${c.to}` : 'Dose changed';
  const brand = c.brand?.to === 'generic' ? ', a generic' : c.brand?.to === 'brand' ? ', the brand' : '';
  return c.to ? `Filled as ${c.to}${brand}` : 'Filled as another product';
}

/** Whether a fill is private: by the view's mark, or by its record or any claim of it, for a mark made since. */
export function fillPrivate(index: PersonIndex, f: MedrecFill): string | undefined {
  return recordsPrivate(index, [f.record, ...(f.claim ? [f.claim] : []), ...f.alsoClaims]) ?? (f.private ? 'marked private' : undefined);
}

function fillOf(index: PersonIndex, f: MedrecFill, name: string): MedicineFill {
  const area = fillPrivate(index, f);
  const quantity = quantityText(f.quantity);
  return {
    id: f.record,
    ...(f.date ? { date: f.date } : {}),
    ...(f.pharmacy ? { pharmacy: f.pharmacy } : {}),
    ...(f.product && f.product !== name ? { product: f.product } : {}),
    ...(quantity ? { quantity } : {}),
    ...(f.daysSupply !== undefined ? { daysSupply: f.daysSupply } : {}),
    ...(f.paid ? { paid: f.paid, ...(f.paidOf === 'claim' ? { paidFromClaim: true as const } : {}) } : {}),
    ...(area ? { private: area } : {}),
  };
}

/** What the records alone say of a medicine's fills, newest first. */
function recordFills(index: PersonIndex, records: MedRecord[]): MedicineFill[] {
  return records
    .filter((r) => isFill(r) && isGiven(r))
    .sort(byDate)
    .reverse()
    .map((r) => {
      const q = r.fields.quantity;
      const quantity = q && typeof q === 'object' && !Array.isArray(q) && typeof (q as { value?: unknown }).value === 'number' ? quantityText(q as { value: number; unit?: string }) : undefined;
      const [pharmacy, days, area] = [str(r.fields.pharmacy), r.fields.days_supply, recordsPrivate(index, [r.id])];
      return { id: r.id, ...(r.date ? { date: r.date } : {}), ...(pharmacy ? { pharmacy } : {}), ...(quantity ? { quantity } : {}), ...(typeof days === 'number' ? { daysSupply: days } : {}), ...(area ? { private: area } : {}) };
    });
}

/** The newest prescription with a fill, else the newest: whose refills are the medicine's. */
const current = (ps: MedrecPrescription[]) => ps.find((p) => p.fills.length) ?? ps[0];

/** The medicine a record is one of, and what its page says, as of `today`. */
export function medicinePage(index: PersonIndex, id: string, today: string): MedicinePage | undefined {
  const lists = medicineList(index, today);
  const all = [...lists.active, ...lists.onHold, ...lists.endedByDate, ...lists.past];
  // The prescription the id is, or holds, before any other of its medicine: its status is that one's.
  const item = all.find((m) => m.latest.id === id) ?? all.find((m) => m.records.some((r) => r.id === id)) ?? all.find((m) => recordsOf(index, m).some((r) => r.id === id));
  if (!item) return undefined;
  const records = recordsOf(index, item);
  const prescriptions = all.filter((m) => m.heading === item.heading).sort((a, b) => (b.latest.date ?? '').localeCompare(a.latest.date ?? ''));
  const line = lineOf(index, records.map((r) => r.id));
  const newest = [...records].sort(byDate).reverse();
  const year = today.slice(0, 4);
  const base = { item, prescriptions, records: records.length, newest: newest[0]?.id ?? item.latest.id, name: item.name, taking: item.active, ...(!item.active && newest[0]?.date ? { since: newest[0].date } : {}) };
  if (!line) {
    const fills = recordFills(index, records);
    const dosage = newest.map((r) => str(r.fields.dosage)).find(Boolean);
    const prescribedBy = newest.find((r) => str(r.fields.prescriber));
    const pharmacy = newest.find((r) => isFill(r) && str(r.fields.pharmacy));
    const own = str(item.latest.fields.dosage);
    return {
      ...base,
      ...(dosage ? { dosage, ...(dosage !== own ? { doseFromNewest: true } : {}) } : {}),
      ...(item.prescriber ? { prescriber: item.prescriber } : {}),
      ...(prescribedBy ? { prescribedBy: prescribedBy.id } : {}),
      ...(pharmacy ? { pharmacy: { name: str(pharmacy.fields.pharmacy)!, record: pharmacy.id } } : {}),
      fills,
      fillsThisYear: fills.filter((f) => f.date?.startsWith(year)).length,
      changes: [],
      unsaid: index.medicinesUnread ?? (index.medicines ? 'medrec’s list of medicines does not have this one, so refills, what was paid and when it runs out are not shown.' : 'Refills, what was paid and when it runs out come with medrec 0.9.18 and later.'),
    };
  }
  const p = current(line.prescriptions);
  const lastPharmacy = [...line.fills].reverse().find((f) => f.pharmacy);
  const d: MedrecDerived = line.derived;
  const paid = d.paidByYear.get(year);
  const dosage = p?.dosage ?? newest.map((r) => str(r.fields.dosage)).find(Boolean);
  const borrowed = !p?.dosage && !!dosage && dosage !== str(item.latest.fields.dosage);
  const prescriber = p?.prescriber ?? item.prescriber;
  const prescribedBy = p?.prescriber ? p.record : newest.find((r) => str(r.fields.prescriber))?.id;
  return {
    ...base,
    name: line.name,
    ...(p ? { factsOf: p.record, factsFilled: p.fills.length > 0, factsDose: !!p.dosage, factsPrescriber: !!p.prescriber } : {}),
    ...(borrowed ? { doseFromNewest: true } : {}),
    ...(dosage ? { dosage } : {}),
    ...(prescriber ? { prescriber } : {}),
    ...(prescribedBy ? { prescribedBy } : {}),
    ...(lastPharmacy ? { pharmacy: { name: lastPharmacy.pharmacy!, record: lastPharmacy.record } } : {}),
    ...(p?.refillsLeft !== undefined && p.refillsAllowed !== undefined ? { refills: { left: p.refillsLeft, allowed: p.refillsAllowed } } : {}),
    ...(p?.valid?.end ? { validUntil: { day: p.valid.end, past: p.valid.end < today } } : {}),
    ...(d.runsOut ? { runsOut: d.runsOut } : {}),
    ...(d.nextRefill ? { nextRefill: d.nextRefill, ...(d.nextRefillDays ? { nextRefillDays: d.nextRefillDays } : {}) } : {}),
    ...(paid ? { paidThisYear: paid } : {}),
    fillsThisYear: line.fills.filter((f) => f.date?.startsWith(year)).length,
    fills: [...line.fills].reverse().map((f) => fillOf(index, f, line.name)),
    changes: [...line.changes].reverse().map((c) => ({ ...(c.date ? { date: c.date } : {}), text: changeText(c), id: c.before })),
  };
}

/**
 * When it runs out and its refills, for a list everyone may see: medrec's
 * `derived.open`, worked out without the private fills, and the refills of
 * the newest open prescription with an open fill, counted without the
 * private ones (its `open`). Nothing of a medicine that is private whole,
 * nor of one with a fill marked since the view was written: medrec worked
 * out its numbers knowing nothing of that mark, so they could tell of it.
 */
export function openSupply(index: PersonIndex, ids: readonly string[]): { runsOut?: string; refills?: { left: number; allowed: number } } {
  const line = lineOf(index, ids);
  if (!line || line.private || recordsPrivate(index, line.records)) return {};
  if (line.fills.some((f) => !f.private && fillPrivate(index, f))) return {};
  const open = line.prescriptions
    .filter((p) => !p.private && !recordsPrivate(index, [p.record]))
    .map((p) => ({ p, fills: p.open?.fills ?? p.fills, left: p.open ? p.open.refillsLeft : p.refillsLeft }));
  const p = open.find((x) => x.fills.length) ?? open[0];
  const shown = !!p && p.left !== undefined && p.p.refillsAllowed !== undefined;
  return { ...(line.open.runsOut ? { runsOut: line.open.runsOut } : {}), ...(shown ? { refills: { left: p.left!, allowed: p.p.refillsAllowed! } } : {}) };
}

/** "2 of 5 refills left", "No refills left of 3". */
export function refillsText(r: { left: number; allowed: number }): string {
  return r.left === 0 ? `No refills left of ${r.allowed}` : `${r.left} of ${r.allowed} ${r.allowed === 1 ? 'refill' : 'refills'} left`;
}

/** "$15.00 for 3 fills", and how many of this year's fills say no amount. */
export function paidText(sums: { paid: Money; fills: number }[], fillsThisYear: number): string {
  const counted = sums.reduce((t, s) => t + s.fills, 0);
  const parts = sums.map((s) => `${formatMoney(s.paid)} for ${s.fills === 1 ? '1 fill' : `${s.fills} fills`}`);
  const unsaid = fillsThisYear - counted;
  return `${parts.join(' and ')}${unsaid > 0 ? `; ${unsaid === 1 ? '1 fill says' : `${unsaid} fills say`} no amount` : ''}`;
}
